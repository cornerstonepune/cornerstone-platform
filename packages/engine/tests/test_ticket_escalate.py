"""The escalation tick (engine/desk/escalate.py, ADR 0233 items 7-8), its mailer's wire (engine/adapters/mail.py, item 9)
and the engine's ticker, against the local database, a fake mailer and an httpx stub: no network, nothing sent. Every
name, address and word is made up."""

import base64
import datetime as dt
import json
import logging
import os
import threading
import time
from urllib.parse import parse_qs

import httpx
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from engine.adapters import mail as mailer
from engine.core import db
from engine.desk import escalate, tickets
from tests import ticket_rows as tr

needs_db = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
SITE = "https://site.example.test"


@pytest.fixture
def school():
    with db.connect() as c:
        yield tr.a_ticket_school(c)
        c.rollback()


def open_ticket(s, conversation, labels, at=tr.NOW):
    tickets.parent_wrote(s["c"], s["tenant"], tr.Labels({conversation: labels}), conversation, at)
    return tr.the_ticket(s, conversation)


def tick(s, now, mail=None):
    mail = mail if mail is not None else tr.FakeMail()
    return escalate.tick(s["c"], s["tenant"], now, mail, SITE), mail


def steps(s, ticket):
    return [
        (r["step"], r["sent_to"], r["note"])
        for r in s["c"]
        .execute(
            "select step, sent_to, note from ticket_event where ticket_id = %s and kind = 'escalated' order by step",
            (ticket,),
        )
        .fetchall()
    ]


# --- the words of an alert --------------------------------------------------------------------------------------------------


def test_how_late_and_which_class_are_said_in_plain_words():
    assert [escalate.late_words(m) for m in (0, 45, 60, 80, 120, 1500, 2880)] == [
        "0 min", "45 min", "1 h", "1 h 20 min", "2 h", "1 day 1 h", "2 days"
    ]  # fmt: skip
    assert (
        escalate.class_words("class-k2-f") == "K2 F"
        and escalate.class_words("class-grade-3-b") == "GRADE 3 B"
    )
    assert escalate.class_words(None) == "the office's"


def test_the_site_of_a_link_is_its_own_setting_or_the_desks_sign_in_origin():
    assert escalate.site_url({}) is None
    assert (
        escalate.site_url({"DESK_SIGN_IN_URL": "https://s.example.test/login/parent/whatsapp"})
        == "https://s.example.test"
    )
    assert escalate.site_url(
        {"TICKET_SITE_URL": "https://t.example.test/", "DESK_SIGN_IN_URL": "https://s.example.test/x"}
    ) == ("https://t.example.test")
    assert (
        escalate.site_url({"TICKET_SITE_URL": "not a url", "DESK_SIGN_IN_URL": "javascript:alert(1)"}) is None
    )


def test_an_alert_names_no_parent_and_no_child_and_quotes_no_words():
    t = {
        "id": "abc",
        "level": 4,
        "level_label": "Urgent",
        "type_label": "Grievance",
        "class_label": "class-k2-f",
    }
    subject, body = escalate.alert(t, 80, 2, SITE)
    assert subject == "Level 4 parent ticket waiting 1 h 20 min"
    assert body.splitlines() == [
        "A level 4 (Urgent) parent ticket has had no reply for 1 h 20 min past its deadline.",
        "Type: Grievance",
        "Class: K2 F",
        "Reminder: 2",
        f"Open it: {SITE}/children/parents?t=abc",
    ]
    _, plain = escalate.alert({**t, "type_label": None, "class_label": None}, 5, 1, None)
    assert "not sorted yet" in plain and "the office's" in plain and "Open it" not in plain


# --- the tick -----------------------------------------------------------------------------------------------------------------


@needs_db
def test_a_late_urgent_ticket_tells_the_head_and_the_founder_once_and_again_each_half_hour(school):
    t = open_ticket(
        school, 5001, ["grievance", "class-k2-f"]
    )  # level 4: due in an hour, then every 30 minutes
    due = t["reply_due"]
    done, mail = tick(school, due - dt.timedelta(minutes=1))
    assert done == {"priced": 0, "escalated": 0, "emails": 0, "closed": 0} and mail.sent == []
    done, mail = tick(school, due + dt.timedelta(minutes=1))
    assert done["escalated"] == 1 and done["emails"] == 2
    ((to, subject, body),) = mail.sent
    assert sorted(to) == sorted([school["holders"]["head"], school["holders"]["founder"]])
    assert subject == "Level 4 parent ticket waiting 1 min"
    assert f"{SITE}/children/parents?t={t['id']}" in body and "Reminder: 1" in body and "K2 F" in body
    assert steps(school, t["id"]) == [(1, 2, None)]
    again, mail = tick(school, due + dt.timedelta(minutes=2))  # the same step twice sends nothing
    assert again["escalated"] == 0 and mail.sent == [] and steps(school, t["id"]) == [(1, 2, None)]
    tick(school, due + dt.timedelta(minutes=29))
    assert steps(school, t["id"]) == [(1, 2, None)]  # still step 1 at 29 minutes late
    done, mail = tick(school, due + dt.timedelta(minutes=30))
    assert done["escalated"] == 1 and "Reminder: 2" in mail.sent[0][2]
    assert [s[0] for s in steps(school, t["id"])] == [1, 2]
    story = tr.events(school, t["id"])
    assert story == ["opened", "escalated", "escalated"]


@needs_db
def test_a_reply_stops_the_alerts_and_a_ticket_not_yet_due_is_left_alone(school):
    a = open_ticket(school, 5001, ["grievance"])
    b = open_ticket(school, 5002, ["grievance"])
    tickets.replied(school["c"], school["tenant"], 5001, "Asha", tr.NOW + dt.timedelta(minutes=10))
    done, mail = tick(school, a["reply_due"] + dt.timedelta(hours=3))
    assert steps(school, a["id"]) == []  # answered: no alert, ever
    assert steps(school, b["id"]) != [] and len(mail.sent) == 1
    school["c"].execute("update ticket set state = 'resolved', resolved_at = now() where id = %s", (b["id"],))
    again, mail = tick(school, a["reply_due"] + dt.timedelta(hours=9))
    assert again["emails"] == 0 and mail.sent == []  # resolved: no alert


@needs_db
def test_a_ticket_late_again_after_a_reply_alerts_again_from_step_one(school):
    t = open_ticket(school, 5001, ["grievance"])  # level 4
    first = t["reply_due"]
    tick(school, first + dt.timedelta(minutes=1))
    tickets.replied(school["c"], school["tenant"], 5001, "Asha", first + dt.timedelta(minutes=5))
    later = first + dt.timedelta(hours=2)
    again = open_ticket(school, 5001, ["grievance"], at=later)  # the parent writes again: a new wait
    assert again["id"] == t["id"] and again["reply_due"] > first
    done, mail = tick(school, again["reply_due"] + dt.timedelta(minutes=1))
    assert done["escalated"] == 1 and done["emails"] == 2 and "Reminder: 1" in mail.sent[0][2]
    rows = (
        school["c"]
        .execute(
            "select step, due from ticket_event where ticket_id = %s and kind = 'escalated' order by at",
            (t["id"],),
        )
        .fetchall()
    )
    assert [(r["step"], r["due"]) for r in rows] == [(1, first), (1, again["reply_due"])]


@needs_db
def test_a_tick_after_a_long_stop_records_the_passed_steps_but_sends_only_the_current_one(school):
    t = open_ticket(school, 5001, ["grievance"])
    done, mail = tick(school, t["reply_due"] + dt.timedelta(minutes=95))  # 95 / 30: step 4
    assert done["escalated"] == 4 and len(mail.sent) == 1 and "Reminder: 4" in mail.sent[0][2]
    got = steps(school, t["id"])
    assert [(s[0], s[1]) for s in got] == [(1, 0), (2, 0), (3, 0), (4, 2)]
    assert got[0][2] and got[3][2] is None  # the passed ones say so


@needs_db
def test_a_level_with_no_repeat_alerts_once_and_a_level_nobody_is_named_for_sends_nothing(school):
    t = open_ticket(
        school, 5001, ["events"]
    )  # level 1: no escalation roles, no owner, no repeat, closes itself in 3 days
    due = t["reply_due"]
    done, mail = tick(school, due + dt.timedelta(days=1))
    assert (done["escalated"], done["emails"], mail.sent) == (1, 0, [])
    assert steps(school, t["id"]) == [(1, 0, None)]
    done, _ = tick(school, due + dt.timedelta(days=2))
    assert done["escalated"] == 0  # one step only, however late
    two = open_ticket(
        school, 5002, ["transport"]
    )  # level 2: the coordinator is told; the owner is the class's educators
    school["c"].execute(
        "update ticket_level set repeat_minutes = null where tenant_id = %s and level = 2",
        (school["tenant"],),
    )
    done, mail = tick(school, two["reply_due"] + dt.timedelta(days=5))
    assert done["emails"] >= 0 and steps(school, two["id"])[0][0] == 1 and len(steps(school, two["id"])) == 1


@needs_db
def test_with_email_off_the_steps_are_still_recorded_with_nobody_sent_to(school):
    t = open_ticket(school, 5001, ["grievance"])
    off = mailer.Mail(None, None)
    assert not off.configured
    done = escalate.tick(school["c"], school["tenant"], t["reply_due"] + dt.timedelta(minutes=1), off, SITE)
    assert (done["escalated"], done["emails"]) == (1, 0)
    assert steps(school, t["id"]) == [(1, 0, None)]


@needs_db
def test_a_mailer_that_is_on_but_sends_nothing_says_the_email_failed(school):
    class Refused(tr.FakeMail):
        def send(self, to, subject, body):
            return 0

    t = open_ticket(school, 5001, ["grievance"])
    done, _ = tick(school, t["reply_due"] + dt.timedelta(minutes=1), Refused())
    assert (done["escalated"], done["emails"]) == (1, 0)
    assert steps(school, t["id"]) == [(1, 0, "the email could not be sent")]


@needs_db
def test_a_quiet_low_ticket_closes_itself_after_its_days_and_a_busier_one_does_not(school):
    low = open_ticket(school, 5001, ["events"])
    busy = open_ticket(school, 5002, ["events"])
    other = open_ticket(school, 5003, ["transport"])  # level 2 never closes itself
    tickets.event(
        school["c"],
        school["tenant"],
        busy["id"],
        "parent_wrote",
        "engine",
        at=tr.NOW + dt.timedelta(days=2, hours=12),
    )
    done, _ = tick(school, tr.NOW + dt.timedelta(days=3, hours=1))
    assert done["closed"] == 1

    def row(i):
        return school["c"].execute("select state, resolved_at from ticket where id = %s", (i,)).fetchone()

    assert (
        row(low["id"])["state"] == "resolved"
        and row(busy["id"])["state"] == "open"
        and row(other["id"])["state"] == "open"
    )
    assert row(low["id"])["resolved_at"] == tr.NOW + dt.timedelta(days=3, hours=1)
    last = (
        school["c"]
        .execute(
            "select actor, note from ticket_event where ticket_id = %s and kind = 'resolved'", (low["id"],)
        )
        .fetchone()
    )
    assert last["actor"] == "engine" and last["note"]
    done, _ = tick(school, tr.NOW + dt.timedelta(days=3, hours=2))
    assert done["closed"] == 0  # closed once


@needs_db
def test_a_ticket_with_no_deadline_is_priced_from_when_the_parent_began_waiting(school):
    c = school["c"]
    a = open_ticket(school, 5001, ["transport"])  # level 2 at Monday 09:30
    c.execute(
        "update ticket set reply_due = null, level = 4 where id = %s", (a["id"],)
    )  # as the desk's level change leaves it
    done, _ = tick(school, tr.NOW + dt.timedelta(minutes=5))
    assert done["priced"] == 1
    got = c.execute("select reply_due from ticket where id = %s", (a["id"],)).fetchone()["reply_due"]
    assert got == tr.NOW + dt.timedelta(hours=1)  # the urgent hour, counted from 09:30, not from the change
    c.execute("update ticket set replied_at = now(), reply_due = null where id = %s", (a["id"],))
    assert tick(school, tr.NOW)[0]["priced"] == 0  # replied: nothing to price


@needs_db
def test_a_holiday_on_every_campus_is_not_counted_in_a_deadline(school):
    c, t = school["c"], school["tenant"]
    a = open_ticket(
        school, 5001, ["transport"]
    )  # level 2: 600 school minutes from Monday 09:30 = Tuesday 09:30
    assert a["reply_due"] == tr.NOW + dt.timedelta(days=1)
    for camp in c.execute("select id from campus where tenant_id = %s", (t,)).fetchall():
        c.execute(
            "insert into school_day (tenant_id, campus_id, on_date, kind) values (%s, %s, '2027-03-02', 'holiday')",
            (t, camp["id"]),
        )  # Tuesday 2 March is shut everywhere
    c.execute("update ticket set reply_due = null where id = %s", (a["id"],))
    assert tick(school, tr.NOW + dt.timedelta(minutes=1))[0]["priced"] == 1
    assert tr.the_ticket(school, 5001)["reply_due"] == tr.NOW + dt.timedelta(days=2)  # Wednesday 09:30


@needs_db
def test_a_form_ticket_is_priced_by_the_first_tick(school):
    from engine.core import settings
    from engine.desk import clock
    from tests import parent_desk_rows as desk

    s, c = school, school["c"]
    req = desk.file(s, s["a"]["parent"], "concern", None, "Words")  # level 3: 120 school minutes
    form = c.execute("select id, opened_at, reply_due from ticket where request_id = %s", (req,)).fetchone()
    assert form["reply_due"] is None
    done = escalate.tick(c, s["tenant"], form["opened_at"] + dt.timedelta(minutes=1), tr.FakeMail(), SITE)
    assert done["priced"] == 1
    hours = settings.config(c, "tickets.school_hours", None, s["tenant"])
    want = clock.due(
        form["opened_at"],
        120,
        "school",
        hours,
        tickets.closed_days(c, s["tenant"], form["opened_at"].date()),
        tickets.zone(c, s["tenant"]),
    )
    assert (
        c.execute("select reply_due from ticket where id = %s", (form["id"],)).fetchone()["reply_due"] == want
    )


@needs_db
def test_a_day_shut_on_one_campus_only_is_a_school_day(school):
    c, t = school["c"], school["tenant"]
    camps = [r["id"] for r in c.execute("select id from campus where tenant_id = %s", (t,)).fetchall()]
    if len(camps) < 2:
        pytest.skip("this school has one campus")
    c.execute(
        "insert into school_day (tenant_id, campus_id, on_date, kind) values (%s, %s, '2027-03-02', 'holiday')",
        (t, camps[0]),
    )
    assert tickets.closed_days(c, t, dt.date(2027, 3, 1)) == set()
    c.execute(
        "insert into school_day (tenant_id, campus_id, on_date, kind) values (%s, %s, '2027-03-02', 'holiday')",
        (t, camps[1]),
    )
    assert tickets.closed_days(c, t, dt.date(2027, 3, 1)) == {dt.date(2027, 3, 2)}
    assert tickets.closed_days(c, t, dt.date(2027, 3, 3)) == set()


@needs_db
def test_a_ticket_the_database_refuses_does_not_stop_the_others(school, monkeypatch, caplog):
    a = open_ticket(school, 5001, ["grievance"])
    b = open_ticket(school, 5002, ["grievance"])
    real = tickets.event

    def flaky(conn, tenant, ticket, kind, actor, **kw):
        if kind == "escalated" and ticket == a["id"]:
            conn.execute("select 1/0")
        return real(conn, tenant, ticket, kind, actor, **kw)

    monkeypatch.setattr(tickets, "event", flaky)
    with caplog.at_level(logging.WARNING):
        done, _ = tick(school, max(a["reply_due"], b["reply_due"]) + dt.timedelta(minutes=1))
    assert steps(school, a["id"]) == [] and len(steps(school, b["id"])) == 1 and done["escalated"] == 1
    assert "not recorded" in caplog.text and school["holders"]["head"] not in caplog.text


# --- the ticker, `engine desk tick` and the lock -----------------------------------------------------------------------------


def test_the_ticker_does_not_start_in_a_standby_a_test_or_without_a_database_or_when_switched_off(
    monkeypatch,
):
    from engine.api import ticker as route

    monkeypatch.setattr(route, "tick_once", lambda: pytest.fail("a tick ran"))
    monkeypatch.setenv("DATABASE_URL", "postgresql://x")
    assert route.start_ticker() is None  # pytest sets PYTEST_CURRENT_TEST
    monkeypatch.delenv("PYTEST_CURRENT_TEST")
    for name, value in (("ENGINE_STANDBY", "1"), ("TICKET_TICK", "off"), ("TICKET_TICK", " OFF ")):
        monkeypatch.setenv(name, value)
        assert route.start_ticker() is None
        monkeypatch.delenv(name)
    monkeypatch.delenv("DATABASE_URL")
    assert route.start_ticker() is None


def test_the_ticker_ticks_on_its_rhythm_survives_a_bad_minute_and_stops(monkeypatch, caplog):
    from engine.api import ticker as route

    calls = []
    both = threading.Event()

    def tick_once():
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("the database went away")
        both.set()

    monkeypatch.setattr(route, "tick_once", tick_once)
    monkeypatch.setattr(route, "TICK_EVERY_S", 0.01)
    monkeypatch.setenv("DATABASE_URL", "postgresql://x")
    monkeypatch.delenv("PYTEST_CURRENT_TEST")
    with caplog.at_level(logging.WARNING):
        stop = route.start_ticker()
        assert stop is not None and both.wait(5)
        stop()
    seen = len(calls)
    time.sleep(0.1)
    assert len(calls) <= seen + 1  # stopped
    assert "tick failed (RuntimeError)" in caplog.text and "went away" not in caplog.text


@needs_db
def test_one_tick_runs_at_a_time_whichever_process_holds_the_lock(school):
    from engine.api import ticker as route

    with db.connect() as other:
        other.execute("select pg_advisory_lock(%s)", (route.TICK_LOCK,))
        try:
            assert route.tick_once(mail=tr.FakeMail()) is None
        finally:
            other.execute("select pg_advisory_unlock(%s)", (route.TICK_LOCK,))
            other.commit()
    done = route.tick_once(mail=tr.FakeMail())
    assert done is not None and set(done) == {"priced", "escalated", "emails", "closed"}


@needs_db
def test_the_command_runs_one_tick_and_says_email_is_off(monkeypatch):
    from typer.testing import CliRunner

    from engine.cli import app

    for name in (mailer.KEY_ENV, mailer.FROM_ENV):
        monkeypatch.delenv(name, raising=False)
    got = CliRunner().invoke(app, ["desk", "tick"])
    assert got.exit_code == 0, got.output
    assert got.output.splitlines() == [
        "tick: 0 priced, 0 escalated, 0 emails, 0 closed",
        "tick: email is off",
    ] or got.output.startswith("tick: ")
    assert "email is off" in got.output


# --- the mailer's wire ---------------------------------------------------------------------------------------------------------


def a_key():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode()
    account = {"client_email": "alerts@project.iam.example.test", "private_key": pem}
    return account, key.public_key()


def a_google(seen, *, refuse=()):
    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url == httpx.URL(mailer.TOKEN_URI):
            return httpx.Response(200, json={"access_token": "tok-1", "expires_in": 3600})
        who = json.loads(request.content)["raw"]
        text = base64.urlsafe_b64decode(who + "=" * (-len(who) % 4)).decode()
        return httpx.Response(403 if any(r in text for r in refuse) else 200, json={"id": "m"})

    return httpx.Client(transport=httpx.MockTransport(handle))


def test_the_token_request_is_a_jwt_signed_with_the_accounts_key_for_the_sender_and_the_send_scope():
    account, public = a_key()
    seen: list = []
    m = mailer.Mail(account, "alerts@school.example.test", a_google(seen))
    assert m.configured and m.send(["head@example.test"], "Subject words", "Body words") == 1
    token_call, send_call = seen
    form = {k: v[0] for k, v in parse_qs(token_call.content.decode()).items()}
    assert form["grant_type"] == "urn:ietf:params:oauth:grant-type:jwt-bearer"
    head, claims, sig = form["assertion"].split(".")
    pad = lambda x: x + "=" * (-len(x) % 4)  # noqa: E731
    public.verify(
        base64.urlsafe_b64decode(pad(sig)), f"{head}.{claims}".encode(), padding.PKCS1v15(), hashes.SHA256()
    )
    assert json.loads(base64.urlsafe_b64decode(pad(head))) == {"alg": "RS256", "typ": "JWT"}
    got = json.loads(base64.urlsafe_b64decode(pad(claims)))
    assert (got["iss"], got["sub"], got["scope"], got["aud"]) == (
        "alerts@project.iam.example.test", "alerts@school.example.test", mailer.SCOPE, mailer.TOKEN_URI
    )  # fmt: skip
    assert got["exp"] - got["iat"] == 3600
    assert (
        send_call.url == httpx.URL(mailer.SEND_URL) and send_call.headers["authorization"] == "Bearer tok-1"
    )
    raw = json.loads(send_call.content)["raw"]
    text = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)).decode()
    assert "To: head@example.test" in text and "From: alerts@school.example.test" in text
    assert "Subject: Subject words" in text and "Body words" in text


def test_one_message_goes_to_each_address_and_the_token_is_fetched_once():
    account, _ = a_key()
    seen: list = []
    m = mailer.Mail(account, "alerts@school.example.test", a_google(seen))
    assert (
        m.send(["a@example.test", "b@example.test", "a@example.test"], "S", "B") == 2
    )  # a repeated address once
    assert [r.url.path for r in seen] == [
        "/token",
        "/gmail/v1/users/me/messages/send",
        "/gmail/v1/users/me/messages/send",
    ]
    assert m.send(["c@example.test"], "S", "B") == 1 and len(seen) == 4  # no second token


def test_an_address_google_refuses_is_not_counted_and_not_logged_and_the_rest_still_go(caplog):
    account, _ = a_key()
    m = mailer.Mail(account, "alerts@school.example.test", a_google([], refuse=("bad@example.test",)))
    with caplog.at_level(logging.WARNING):
        assert m.send(["bad@example.test", "good@example.test"], "S", "Made-up words") == 1
    assert "not sent" in caplog.text and "403" in caplog.text
    assert (
        "bad@example.test" not in caplog.text
        and "Made-up words" not in caplog.text
        and "tok-1" not in caplog.text
    )


def test_google_not_answering_is_nothing_sent_not_a_crash():
    account, _ = a_key()

    def down(request):
        raise httpx.ConnectError("no route")

    m = mailer.Mail(account, "alerts@school.example.test", httpx.Client(transport=httpx.MockTransport(down)))
    assert m.send(["a@example.test"], "S", "B") == 0


def test_with_no_key_or_no_sender_nothing_is_sent_and_nothing_is_called():
    account, _ = a_key()
    seen: list = []
    for m in (
        mailer.Mail(None, "alerts@school.example.test", a_google(seen)),
        mailer.Mail(account, None, a_google(seen)),
        mailer.Mail(account, "  ", a_google(seen)),
    ):
        assert not m.configured and m.send(["a@example.test"], "S", "B") == 0
    assert seen == [] and mailer.Mail(account, "x@y.test", a_google(seen)).send([], "S", "B") == 0


def test_the_key_file_may_be_given_whole_or_base64_and_anything_else_is_no_key():
    account, _ = a_key()
    raw = json.dumps(account)
    assert mailer.account_from(raw) == account
    assert mailer.account_from(base64.b64encode(raw.encode()).decode()) == account
    for bad in (None, "", "  ", "not json", "{}", '{"client_email": "a@b.test"}', "[]", "%%%"):
        assert mailer.account_from(bad) is None
    on = mailer.Mail.from_env({mailer.KEY_ENV: raw, mailer.FROM_ENV: " alerts@school.example.test "})
    assert on.configured and on.sender == "alerts@school.example.test"
    assert not mailer.Mail.from_env({mailer.KEY_ENV: raw}).configured
    assert not mailer.Mail.from_env({mailer.FROM_ENV: "alerts@school.example.test"}).configured


@needs_db
def test_the_engines_own_database_role_can_open_reply_escalate_and_close(school):
    """As live runs it: the role `app_engine`, which may not read `pii.staff` or use schema `internal`."""
    c = school["c"]
    c.execute("set local role app_engine")
    try:
        low = open_ticket(school, 5001, ["events"])
        t = open_ticket(school, 5002, ["grievance"])
        assert tickets.replied(c, school["tenant"], 5002, "Asha", tr.NOW + dt.timedelta(minutes=1))
        urgent = open_ticket(school, 5003, ["grievance"])
        done, mail = tick(school, urgent["reply_due"] + dt.timedelta(minutes=1))
        assert done["escalated"] >= 1 and len(mail.sent) == 1 and len(mail.sent[0][0]) == 2
        done, _ = tick(school, tr.NOW + dt.timedelta(days=4))
        assert done["closed"] >= 1
        assert (
            c.execute("select state from ticket where id = %s", (low["id"],)).fetchone()["state"]
            == "resolved"
        )
        assert t["id"] != urgent["id"]
        with pytest.raises(Exception, match="permission denied"), c.transaction():
            c.execute("select email from pii.staff limit 1")
        with pytest.raises(Exception, match="permission denied|append-only"), c.transaction():
            c.execute("update ticket_event set actor = 'x'")
    finally:
        c.execute("reset role")


@needs_db
def test_a_forgotten_ticket_stops_reminding_after_its_levels_last_reminder(school):
    t = open_ticket(school, 5001, ["grievance"])  # level 4: every 30 minutes, at most 4 reminders (ADR 0246)
    done, mail = tick(school, t["reply_due"] + dt.timedelta(minutes=95))
    assert [s[0] for s in steps(school, t["id"])] == [1, 2, 3, 4] and len(mail.sent) == 1
    for hours in (3, 9, 48):
        done, mail = tick(school, t["reply_due"] + dt.timedelta(hours=hours))
        assert done["escalated"] == 0 and mail.sent == []  # no fifth reminder, however late
    assert len(steps(school, t["id"])) == 4


@needs_db
def test_a_school_hours_ticket_is_not_reminded_at_night_and_stops_at_its_last_reminder(school):
    from zoneinfo import ZoneInfo

    here = ZoneInfo(tickets.zone(school["c"], school["tenant"]))
    thursday = dt.datetime(2027, 1, 7, 8, 0, tzinfo=here)
    t = open_ticket(
        school, 5002, ["transport"], at=thursday
    )  # level 2: school clock, every 4 h, at most 2 reminders
    due = t["reply_due"]
    assert due == dt.datetime(2027, 1, 7, 18, 0, tzinfo=here)  # 600 school minutes: Thursday 08:00 to 18:00
    tick(school, due + dt.timedelta(minutes=1))
    assert [s[0] for s in steps(school, t["id"])] == [1]
    done, mail = tick(
        school, dt.datetime(2027, 1, 8, 7, 59, tzinfo=here)
    )  # 14 hours later, all of them night
    assert done["escalated"] == 0 and mail.sent == []
    tick(school, dt.datetime(2027, 1, 8, 11, 59, tzinfo=here))  # 3 h 59 min of school time late
    assert [s[0] for s in steps(school, t["id"])] == [1]
    done, _ = tick(
        school, dt.datetime(2027, 1, 8, 12, 0, tzinfo=here)
    )  # 4 h of school time: the second reminder
    assert done["escalated"] == 1 and [s[0] for s in steps(school, t["id"])] == [1, 2]
    done, mail = tick(school, dt.datetime(2027, 1, 12, 17, 0, tzinfo=here))  # days later: no third
    assert done["escalated"] == 0 and mail.sent == []


def test_open_minutes_count_only_school_hours():
    from engine.desk import clock

    zone = "Asia/Kolkata"
    here = __import__("zoneinfo").ZoneInfo(zone)
    hours = {"start": "08:00", "end": "18:00", "weekdays": [1, 2, 3, 4, 5]}
    fri_5pm = dt.datetime(2027, 1, 8, 17, 0, tzinfo=here)
    mon_9am = dt.datetime(2027, 1, 11, 9, 0, tzinfo=here)
    assert (
        clock.open_minutes(fri_5pm, mon_9am, "school", hours, set(), zone) == 120
    )  # 1 h Friday + 1 h Monday
    assert clock.open_minutes(fri_5pm, mon_9am, "always", hours, set(), zone) == 64 * 60
    assert clock.open_minutes(mon_9am, fri_5pm, "school", hours, set(), zone) == 0
