"""Messages to parents (supabase/migrations/20270427090000_parent_messages.sql, engine/family/messages.py, ADR 0243): who a
message reaches (email to both parents, WhatsApp to one a family), the three gates before anything goes (a test, Meta's
approval of the WhatsApp words, an Owner), the day's WhatsApp cap, words never changed, and the engine sending what an
approval queued. Made-up families and fake Meta and Gmail; rolled back."""

import os
import uuid

import psycopg.errors
import pytest

from engine.adapters.meta import MetaError
from engine.core import db
from engine.desk import messages
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


class FakeMail:
    configured = True

    def __init__(self, refuse=()):
        self.sent, self.refuse = [], set(refuse)

    def send_one(self, to, subject, text, html=None, attachment=None, reply_to=None):
        if to in self.refuse:
            return "Google refused it (HTTP 400)"
        self.sent.append((to, subject, html))
        return None


class FakeMeta:
    configured = True
    Error = MetaError

    def __init__(self, status="PENDING"):
        self.status, self.sent, self.asked = status, [], []

    def submit_template(self, name, components):
        self.asked.append((name, components))
        return "tmpl-1", self.status

    def template_status(self, template_id):
        return "APPROVED", None

    def send_template(self, to, name, header):
        self.sent.append((to, name))
        return "wamid.1"


def school(c):
    """A class of its own with two families: A (two parents, each with email and phone), B (one parent, email only)."""
    t = rows.tenant(c)
    tag = uuid.uuid4().hex[:6]
    cls = rows.a_class(c, f"M{tag}", "G3", t)
    fams = {}
    for name, parents in (("A", [("a0", "9876500001"), ("a1", "9876500002")]), ("B", [("b0", None)])):
        child = rows.a_child_in(c, f"M{tag}", "G3", "1" if name == "A" else "2", t)
        rows.a_programme(c, child, "G3", t)
        fam = c.execute("insert into family (tenant_id) values (%s) returning id", (t,)).fetchone()["id"]
        c.execute(
            "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)", (child, t, fam)
        )
        for who, phone in parents:
            p = c.execute(
                "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
                (t, fam),
            ).fetchone()["id"]
            c.execute(
                "insert into pii.parent (tenant_id, parent_id, first_name, last_name, email, phone)"
                " values (%s, %s, %s, 'Testfamily', %s, %s)",
                (t, p, who, f"{who}-{tag}@example.test", phone),
            )
        fams[name] = fam
    coordinator = rows.a_person(c, f"msg-coord-{tag}@cornerstone.test", role="coordinator")
    owner = rows.a_person(c, f"msg-owner-{tag}@cornerstone.test", role="coordinator")
    c.execute(
        "insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)"
        " values (%s, %s, 'owner', current_date - 1, 'tests')",
        (t, owner["ask_as"]),
    )
    educator = rows.a_person(c, f"msg-edu-{tag}@cornerstone.test", role="educator")
    return {"t": t, "cls": str(cls), "fams": fams, "coord": coordinator, "owner": owner, "edu": educator}


def reach(c, audience):
    return c.execute(
        "select * from public.message_reach(%s::jsonb)", (psycopg.types.json.Jsonb(audience),)
    ).fetchone()


def draft(c, s, channels=("email", "whatsapp", "home"), audience=None):
    return c.execute(
        "select public.message_draft('New campus', 'We have **news**.', null, %s, %s::jsonb) as id",
        (list(channels), psycopg.types.json.Jsonb(audience or {"classes": [s["cls"]]})),
    ).fetchone()["id"]


def savepoint_raises(c, sql, args, words):
    c.execute("savepoint s")
    with pytest.raises(psycopg.errors.RaiseException, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


def test_email_goes_to_both_parents_and_whatsapp_to_one_a_family(c):
    s = school(c)
    rows.asking_as(c, s["coord"])
    r = reach(c, {"classes": [s["cls"]]})
    assert (r["families"], r["emails"], r["phones"], r["no_address"]) == (2, 3, 1, 0)
    r = reach(c, {"classes": [s["cls"]], "whatsapp_parents": "both", "email_parents": "one"})
    assert (r["emails"], r["phones"]) == (2, 2)
    assert reach(c, {"classes": [s["cls"]], "grades": ["K1"]})["families"] == 0


def test_nothing_goes_before_a_test_metas_approval_and_an_owner(c):
    s = school(c)
    rows.asking_as(c, s["coord"])
    m = draft(c, s)
    approve = "select public.message_approve(%s)"
    savepoint_raises(c, approve, (m,), "only an Owner")
    rows.asking_as(c, s["owner"])
    savepoint_raises(c, approve, (m,), "send a test first")
    c.execute(
        "update parent_message set tested_at = now(), tested_by = %s where id = %s", (s["owner"]["ask_as"], m)
    )
    savepoint_raises(c, approve, (m,), "WhatsApp has not approved")
    c.execute(
        "update parent_message set template_state = 'approved', template_name = 'cs_msg_x' where id = %s",
        (m,),
    )
    assert c.execute(approve, (m,)).fetchone()["message_approve"] == 4  # 3 emails + 1 WhatsApp
    got = c.execute("select state, notice_id from parent_message where id = %s", (m,)).fetchone()
    assert got["state"] == "sending" and got["notice_id"] is not None
    savepoint_raises(c, "update parent_message set body = 'Other words' where id = %s", (m,), "never changed")
    savepoint_raises(c, approve, (m,), "already approved")


def test_someone_without_the_right_cannot_count_write_or_approve(c):
    s = school(c)
    rows.asking_as(c, s["edu"])
    savepoint_raises(c, "select * from public.message_reach('{}'::jsonb)", (), "may write notices")
    savepoint_raises(
        c, "select public.message_draft('x', 'y', null, '{email}', '{}'::jsonb)", (), "may write notices"
    )


def test_a_send_over_the_days_whatsapp_cap_is_refused(c):
    s = school(c)
    c.execute(
        "insert into config (tenant_id, key, value) values (%s, 'messages.whatsapp_day', '0'::jsonb)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (s["t"],),
    )
    rows.asking_as(c, s["owner"])
    m = draft(c, s, channels=("whatsapp",))
    c.execute(
        "update parent_message set tested_at = now(), tested_by = %s, template_state = 'approved' where id = %s",
        (s["owner"]["ask_as"], m),
    )
    savepoint_raises(c, "select public.message_approve(%s)", (m,), "more WhatsApp chats than are left")


def test_the_engine_asks_meta_then_sends_what_was_queued_and_records_a_refusal(c):
    s = school(c)
    rows.asking_as(c, s["owner"])
    m = draft(c, s, channels=("email", "whatsapp"))
    meta, mail = FakeMeta(), FakeMail()
    messages.tick(c, s["t"], meta, mail, commit=False)
    assert meta.asked and meta.asked[0][0] == messages.template_name(m)
    assert (
        c.execute("select template_state from parent_message where id = %s", (m,)).fetchone()[
            "template_state"
        ]
        == "approved"  # asked, then read back in the same minute
    )
    tag = s["coord"]["email"].split("-")[-1].split("@")[0]
    said = messages.send_test(c, s["t"], m, s["owner"]["ask_as"], "9876500099", "me@example.test", meta, mail)
    assert said == {"email": None, "whatsapp": None}
    c.execute("select public.message_approve(%s)", (m,))
    refuse = FakeMail(refuse=[f"a1-{tag}@example.test"])
    done = messages.tick(c, s["t"], meta, refuse, commit=False)
    assert (done["email"], done["whatsapp"], done["failed"], done["finished"]) == (2, 1, 1, 1)
    states = {
        r["state"]: r["n"]
        for r in c.execute(
            "select state, count(*) as n from parent_message_send where message_id = %s group by state", (m,)
        ).fetchall()
    }
    assert states == {"sent": 3, "failed": 1}
    assert c.execute("select state from parent_message where id = %s", (m,)).fetchone()["state"] == "sent"


def test_the_words_become_an_email_and_whatsapps_own_marks():
    md = "Dear parents,\n\n**Big** news, _really_.\n- one\n- two\n\nSee [the plan](https://example.org/p)."
    assert (
        messages.to_whatsapp(md)
        == "Dear parents,\n\n*Big* news, _really_.\n- one\n- two\n\nSee the plan: https://example.org/p."
    )
    h = messages.to_html(md)
    assert "<strong>Big</strong>" in h and "<em>really</em>" in h and "<ul><li>one</li><li>two</li></ul>" in h
    assert '<a href="https://example.org/p">the plan</a>' in h
    assert messages.to_html("<script>") == "<p>&lt;script&gt;</p>"
    assert [messages.whatsapp_to(x) for x in ("98765 43210", "+91 98765 43210", "12345", None)] == [
        "919876543210",
        "919876543210",
        None,
        None,
    ]
