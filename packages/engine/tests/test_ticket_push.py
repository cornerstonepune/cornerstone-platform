"""Phone alerts for parent tickets (ADR 0237): a member of staff turns alerts on per device (their own row only), and a
ticket alerts the devices of those who see it, or of an escalation step's roles; a gone device is forgotten. Every
address and key is made up; nothing is sent anywhere (a fake push)."""

import datetime as dt
import os
from types import SimpleNamespace

import psycopg
import pytest

from engine.adapters.push import Push
from engine.core import db
from engine.desk import alerts, escalate, tickets
from tests import ticket_rows as tr

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY_P = "B" + "x" * 86  # the browser's keys, made up
KEY_A = "a" * 22


class FakePush:
    configured = True

    def __init__(self, gone=()):
        self.sent: list[tuple[str, dict]] = []
        self.gone = set(gone)

    def send(self, device, payload):
        if device["endpoint"] in self.gone:
            return "gone"
        self.sent.append((device["endpoint"], dict(payload)))
        return "sent"


@pytest.fixture
def school():
    with db.connect() as c:
        s = tr.a_ticket_school(c)
        for who in ("teacher", "teacher2", "office", "head"):
            tr.as_staff(s, who, "select public.push_subscribe(%s, %s, %s)", (url(s, who), KEY_P, KEY_A))
        yield s
        c.rollback()


def url(s, who):
    return f"https://push.example.test/{s['slug']}/{who}"


def opened(s, conversation, labels):
    tickets.parent_wrote(s["c"], s["tenant"], tr.Labels({conversation: labels}), conversation, tr.NOW)
    return tr.the_ticket(s, conversation)


def to(push):
    return sorted(e.rsplit("/", 1)[1] for e, _ in push.sent)


def test_a_class_ticket_alerts_that_class_and_a_classless_one_the_desk_readers(school):
    s, c = school, school["c"]
    push = FakePush()
    t = opened(s, 8101, ["class-k2-f", "pickup"])
    assert alerts.tell(c, s["tenant"], t["id"], push) == 1
    assert to(push) == ["teacher"]  # K2 F's educator; not K2 G's, not the coordinator
    _, said = push.sent[0]
    assert said == {
        "title": "Level 2 parent ticket",
        "body": "Late, early or changed pickup · K2 F",
        "url": f"/children/parents?t={t['id']}",
        "tag": f"ticket-{t['id']}",
    }  # no name, no number, no words
    push = FakePush()
    office = opened(s, 8102, [])
    assert alerts.tell(c, s["tenant"], office["id"], push) == 2
    assert to(push) == ["head", "office"]  # the coordinator and the head read every class


def test_an_escalation_step_alerts_its_roles_phones(school):
    s, c = school, school["c"]
    t = opened(s, 8103, ["class-k2-f", "pickup"])
    push = FakePush()
    late = t["reply_due"] + dt.timedelta(minutes=5)
    escalate.tick(c, s["tenant"], late, tr.FakeMail(), "https://site.example.test", push)
    assert to(push) == ["office"]  # level 2 escalates to the coordinator
    assert push.sent[0][1]["title"].startswith("Level 2 parent ticket late ")


def test_a_gone_device_is_forgotten_and_push_off_reads_nothing(school):
    s, c = school, school["c"]
    t = opened(s, 8104, ["class-k2-f"])
    assert alerts.tell(c, s["tenant"], t["id"], FakePush(gone={url(s, "teacher")})) == 0
    left = c.execute(
        "select count(*) as n from staff_push where endpoint = %s", (url(s, "teacher"),)
    ).fetchone()
    assert left["n"] == 0
    assert alerts.tell(c, s["tenant"], t["id"], Push(None, None)) == 0  # not configured: nothing sent
    assert alerts.tell(c, s["tenant"], t["id"], None) == 0


def test_a_person_writes_and_removes_only_their_own_device(school):
    s, c = school, school["c"]
    # the same browser signed in by someone else becomes theirs
    tr.as_staff(s, "teacher2", "select public.push_subscribe(%s, %s, %s)", (url(s, "teacher"), KEY_P, KEY_A))
    who = c.execute("select staff_id from staff_push where endpoint = %s", (url(s, "teacher"),)).fetchone()
    two = c.execute("select staff_id from staff_push where endpoint = %s", (url(s, "teacher2"),)).fetchone()
    assert who["staff_id"] == two["staff_id"]
    tr.as_staff(s, "office", "select public.push_unsubscribe(%s)", (url(s, "head"),))  # not theirs: nothing
    assert c.execute("select 1 from staff_push where endpoint = %s", (url(s, "head"),)).fetchone()
    tr.as_staff(s, "head", "select public.push_unsubscribe(%s)", (url(s, "head"),))
    assert not c.execute("select 1 from staff_push where endpoint = %s", (url(s, "head"),)).fetchone()
    with pytest.raises(psycopg.Error):  # an address that is not a push service's https
        tr.as_staff(s, "head", "select public.push_subscribe(%s, %s, %s)", ("http://x", KEY_P, KEY_A))
    with pytest.raises(psycopg.Error):  # the site writes the table only through the doors
        tr.as_staff(s, "head", "delete from staff_push")


def test_the_alert_names_the_class_as_the_bell_does():
    assert alerts.class_words("class-grade-1-a") == "Grade 1 A"
    assert alerts.class_words("class-k2-u236a") == "K2 U236A"
    assert alerts.class_words(None) == "Office"


def test_only_people_holding_the_tickets_right_are_told(school):
    s, c = school, school["c"]
    t = opened(s, 8105, ["class-k2-f"])
    c.execute(
        "update role set rights = array_remove(rights, 'tickets') where tenant_id = %s"
        " and code in ('class_teacher', 'educator')",  # by the class grant and by the main role
        (s["tenant"],),
    )
    push = FakePush()
    assert (
        alerts.tell(c, s["tenant"], t["id"], push) == 0
    )  # the page would not open for them: no alert either


def test_a_late_level_1_ticket_alerts_nobody_as_its_email(school):
    s, c = school, school["c"]
    t = opened(s, 8106, ["class-k2-f"])
    c.execute("update ticket set level = 1 where id = %s", (t["id"],))
    push = FakePush()
    escalate.tick(c, s["tenant"], tr.NOW + dt.timedelta(days=2), tr.FakeMail(), None, push)
    assert push.sent == []


def test_the_push_service_saying_gone_is_gone(monkeypatch):
    from engine.adapters import push as adapter

    def refused(status):
        def send(*_a, **_k):
            raise adapter.WebPushException("no", response=SimpleNamespace(status_code=status))

        return send

    p = adapter.Push("k" * 43, "mailto:office@example.test")
    device = {"endpoint": "https://push.example.test/x", "p256dh": KEY_P, "auth": KEY_A}
    for status, said in ((410, "gone"), (404, "gone"), (500, "failed")):
        monkeypatch.setattr(adapter, "webpush", refused(status))
        assert p.send(device, {"title": "t"}) == said
    monkeypatch.setattr(adapter, "webpush", lambda *_a, **_k: None)
    assert p.send(device, {"title": "t"}) == "sent"
    assert (
        adapter.Push("k", "office@example.test").configured is False
    )  # the subject must be mailto: or https:


def test_a_failed_alert_never_undoes_the_ticket(school, monkeypatch):
    from engine.api.routes import desk as route

    s, c = school, school["c"]

    def broken(conn, *_a, **_k):
        conn.execute("select 1 / 0")

    monkeypatch.setattr(route.alerts, "tell", broken)
    said = route._parent_wrote(c, s["tenant"], tr.Labels({8107: ["class-k2-f"]}), 8107, {})
    assert said == "opened"
    assert tr.the_ticket(s, 8107)["state"] == "open"  # recorded, and the connection still works
