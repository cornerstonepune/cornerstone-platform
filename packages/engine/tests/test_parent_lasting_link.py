"""A parent's lasting link (ADR 0298) in the database, and the WhatsApp code that lets a new phone in (ADR 0299,
engine/desk/page_code.py). Rows rolled back; everyone is made up."""

import os

import psycopg
import pytest

from engine.core import db
from engine.desk import page_code
from tests import parent_desk_rows as desk

pytestmark = [
    pytest.mark.core,
    pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)"),
]
A, B = "9000000101", "9000000201"
SAID = "Please open my family's page on this phone too. Code 123456"


def checking(s, number):
    """The new-phone check: on with a number, off with none (ADR 0299)."""
    s["c"].execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'parent.whatsapp_number', to_jsonb(%s::text), 'test')"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (s["tenant"], number),
    )


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        checking(s, "919000000000")
        yield s
        c.rollback()


def made(s, who="a", h="h-a"):
    p = s[who]["parent"]
    s["c"].execute("select pii.office_page_link(%s, %s, %s, 'office@school.test')", (s["tenant"], p, h))
    return h


def opens(s, h, ask=None):
    return s["c"].execute("select * from pii.open_page_link(%s, %s)", (h, ask)).fetchone()


def asks(s, h, ask, code="123456"):
    return s["c"].execute("select pii.ask_page_link(%s, %s, %s) as ok", (h, ask, code)).fetchone()["ok"]


def event(phone):
    return {"conversation": {"id": 5, "contact_inbox": {"source_id": f"91{phone}"}}}


def phone_of(s, who):
    q = "select phone from pii.parent where parent_id = %s"
    return s["c"].execute(q, (s[who]["parent"],)).fetchone()["phone"]


def test_the_first_phone_opens_it_and_a_second_does_not(school):
    h = made(school)
    assert opens(school, h)["parent_id"] == school["a"]["parent"]
    assert opens(school, h) is None
    assert opens(school, h, "somebody") is None
    made(school)  # the office takes it again to send: the same row, and the first opening is not given back
    assert opens(school, h) is None


def test_with_the_check_off_every_phone_opens_it(school):
    checking(school, "")
    h = made(school)
    first = opens(school, h)
    assert first["parent_id"] == school["a"]["parent"]
    assert opens(school, h) == first


def test_a_code_from_the_parents_own_number_lets_in_the_phone_that_asked_once(school):
    c, t = school["c"], school["tenant"]
    h = made(school)
    opens(school, h)
    assert asks(school, h, "ask-1")
    assert opens(school, h, "ask-1") is None
    assert (
        page_code.confirm(c, t, event(phone_of(school, "b")), SAID) is False
    )  # another parent sent the code
    assert page_code.confirm(c, t, event(phone_of(school, "a")), SAID.replace("123456", "654321")) is False
    assert opens(school, h, "ask-1") is None
    assert page_code.confirm(c, t, event(phone_of(school, "a")), SAID) is True
    assert asks(school, h, "ask-2", "222222") is False  # nobody takes the place of a confirmed ask
    assert opens(school, h, "ask-2") is None
    assert opens(school, h, "ask-1")["parent_id"] == school["a"]["parent"]
    assert opens(school, h, "ask-1") is None


def test_a_late_code_confirms_nothing(school):
    c, h = school["c"], made(school)
    opens(school, h)
    asks(school, h, "ask-1")
    c.execute("update parent_wa_link set ask_until = now() - interval '1 second' where token_hash = %s", (h,))
    assert page_code.confirm(c, school["tenant"], event(phone_of(school, "a")), SAID) is False


def test_cancelling_and_a_changed_phone_close_it(school):
    c, a = school["c"], school["a"]
    h = made(school)
    n = c.execute(
        "select pii.close_page_links(%s, %s, 'office@school.test') as n", (school["tenant"], a["parent"])
    )
    assert n.fetchone()["n"] == 1
    assert opens(school, h) is None
    with pytest.raises(psycopg.errors.RaiseException), c.transaction():
        made(school)  # the same key never comes back
    two = made(school, h="h-two")
    c.execute("update pii.parent set phone = '9000000999' where parent_id = %s", (a["parent"],))
    assert opens(school, two) is None


def test_the_one_time_door_never_opens_a_lasting_link(school):
    h = made(school)
    assert school["c"].execute("select * from pii.open_wa_link(%s)", (h,)).fetchone() is None


@pytest.mark.parametrize(
    "words, code",
    [
        (SAID, "123456"),
        ("please open my family\u2019s page on this phone too.\ncode 000111", "000111"),
        ("My code is 123456", None),
        ("Please open my family's page on this phone too. Code 12345", None),
        (None, None),
    ],
)
def test_only_the_pages_own_message_carries_a_code(words, code):
    assert page_code.code_in(words) == code


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"conversation": None},
        {"conversation": {"contact_inbox": {"source_id": "a-web-visitor"}}},
        {"sender": {"phone_number": "+919000000101"}},
    ],
)
def test_a_message_whatsapp_gives_no_number_for_confirms_nothing(body):
    assert page_code.sent_from(body) is None


def test_the_webhook_confirms_the_phone_closes_the_chat_and_opens_no_ticket(school):
    """Even when Chatwoot will not close the chat, the parent's phone is confirmed."""
    c, h = school["c"], made(school)
    opens(school, h)
    asks(school, h, "ask-1")
    done = []

    class Chat:
        def set_status(self, conversation, status):
            done.append((conversation, status))
            raise RuntimeError("Chatwoot is down")

    assert page_code.arrived(c, school["tenant"], Chat(), 5, event(phone_of(school, "a")), SAID) is True
    assert done == [(5, "resolved")]
    assert opens(school, h, "ask-1")["parent_id"] == school["a"]["parent"]
    assert page_code.arrived(c, school["tenant"], Chat(), 5, event(phone_of(school, "a")), "Hello") is False
