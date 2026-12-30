"""The engine sends parent messages as its own role, not only as the owner (ADR 0332, page check point 213). It counts the
WhatsApp chats left today through `internal.whatsapp_left`, which was granted to no one; the other tests of a send connect
as the owner, so they could not see it. Made-up families and fake Meta and Gmail; rolled back."""

import os

import psycopg.errors
import pytest

from engine.desk import messages
from tests import rows
from tests.test_parent_messages import (  # noqa: F401  (c is the fixture)
    FakeMail,
    FakeMeta,
    FakeOwn,
    c,
    draft,
    school,
)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def test_a_message_goes_out_when_the_engine_is_its_own_role(c):  # noqa: F811
    s = school(c)
    rows.asking_as(c, s["owner"])
    m = draft(c, s, channels=("email", "whatsapp"))
    meta, mail = FakeMeta(), FakeMail()
    c.execute("set local role app_engine")
    messages.tick(c, s["t"], meta, mail, FakeOwn(), commit=False)
    messages.send_test(
        c, s["t"], m, s["owner"]["ask_as"], "9876500099", "me@example.test", meta, mail, FakeOwn()
    )
    c.execute("reset role")
    c.execute("select public.message_approve(%s)", (m,))
    c.execute("set local role app_engine")
    done = messages.tick(c, s["t"], meta, mail, FakeOwn(), commit=False)
    assert (done["email"], done["whatsapp"], done["failed"], done["finished"]) == (3, 1, 0, 1)


def test_the_engine_is_given_the_count_and_nothing_else_of_internal(c):  # noqa: F811
    open_to_it = {
        r["name"]
        for r in c.execute(
            "select p.proname as name from pg_proc p where p.pronamespace = 'internal'::regnamespace"
            " and has_function_privilege('app_engine', p.oid, 'execute')"
        ).fetchall()
    }
    assert open_to_it == {"whatsapp_left", "fee_receipts_earlier", "fee_receipts_earlier_dry"}
    c.execute("set local role app_engine")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        c.execute("select internal.message_writer()")
