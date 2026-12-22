"""Hidden (ADR 0227 items 2-5): the pay link's two doors hold the rules whoever calls them. A link is made only while
the school's switch is on, for a parent whose phone still gives them back, naming who made it, for 14 days at most; it
opens only while all of that still holds; a changed phone ends it; another school's switch changes nothing; and the
Pay page's door gives the family's reference and nothing of another family. Access and privacy. Rolled back."""

import os
import re
from datetime import date

import psycopg
import pytest

from engine.core import db
from tests import fee_rows
from tests.test_fee_remind import _charge, _parent

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

H = "a" * 64
H2 = "b" * 64


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["family"] = fee_rows.a_family(c, s)
        s["meera"] = _parent(c, s, s["family"], "Meera", "9876511101")
        s["other_family"] = fee_rows.a_family(c, s)
        s["asha"] = _parent(c, s, s["other_family"], "Asha", "9876511102")
        yield c, s
        c.rollback()


def switch(c, tenant, on, days=14):
    c.execute(
        "insert into config (tenant_id, key, value) values (%s, 'fees.pay_link', %s::jsonb)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (tenant, f'{{"on": {"true" if on else "false"}, "days": {days}}}'),
    )


def make(c, s, parent, h=H, actor="office@school.test"):
    return c.execute(
        "select pii.office_pay_link(%s, %s, %s, %s) as ends", (s["tenant"], parent, h, actor)
    ).fetchone()["ends"]


def opens(c, h=H):
    return c.execute("select pii.pay_link_parent(%s) as p", (h,)).fetchone()["p"]


def refused(c, fn):
    with pytest.raises(psycopg.Error), c.transaction():
        fn()


def test_switched_off_no_link_is_made_and_none_opens(school):
    c, s = school
    refused(c, lambda: make(c, s, s["meera"]))  # no row at all: off
    switch(c, s["tenant"], False)
    refused(c, lambda: make(c, s, s["meera"]))
    switch(c, s["tenant"], True)
    make(c, s, s["meera"])
    assert opens(c) == s["meera"]
    switch(c, s["tenant"], False)  # turned off again: a link already sent stops opening
    assert opens(c) is None
    switch(c, s["tenant"], True)
    assert opens(c) == s["meera"]


def test_a_link_names_who_made_it_holds_a_real_hash_and_lasts_fourteen_days_at_most(school):
    c, s = school
    switch(c, s["tenant"], True, days=400)
    refused(c, lambda: make(c, s, s["meera"], actor=""))
    refused(c, lambda: make(c, s, s["meera"], actor="   "))
    refused(c, lambda: make(c, s, s["meera"], h=""))
    refused(c, lambda: make(c, s, s["meera"], h="the-token-itself"))  # a sha-256 in hex, never the token
    make(c, s, s["meera"])
    row = c.execute(
        "select made_by, expires_at <= now() + interval '14 days' as capped, expires_at > now() + interval '13 days' as long"
        " from parent_pay_link where token_hash = %s",
        (H,),
    ).fetchone()
    assert (row["made_by"], row["capped"], row["long"]) == ("office@school.test", True, True)
    refused(
        c,
        lambda: c.execute(
            "insert into parent_pay_link (tenant_id, parent_id, token_hash, made_by, expires_at)"
            " values (%s, %s, %s, 'x', now() + interval '15 days')",
            (s["tenant"], s["meera"], "c" * 64),
        ),
    )
    switch(c, s["tenant"], True, days=0)  # a nonsense setting is at least a day
    make(c, s, s["meera"], h=H2)
    assert opens(c, H2) == s["meera"]


def test_one_live_link_a_parent_and_an_unknown_or_ended_one_opens_nothing(school):
    c, s = school
    switch(c, s["tenant"], True)
    make(c, s, s["meera"])
    make(c, s, s["asha"], h="d" * 64)
    make(c, s, s["meera"], h=H2)  # Meera's second: her first ends, Asha's stays
    assert (opens(c), opens(c, H2), opens(c, "d" * 64)) == (None, s["meera"], s["asha"])
    assert opens(c, "e" * 64) is None and opens(c, "") is None and opens(c, None) is None
    c.execute(
        "update parent_pay_link set created_at = now() - interval '15 days', expires_at = now() - interval '1 day' where token_hash = %s",
        (H2,),
    )
    assert opens(c, H2) is None


def test_a_parent_whose_phone_changed_or_is_shared_or_gone_has_no_link(school):
    c, s = school
    switch(c, s["tenant"], True)
    make(c, s, s["meera"])
    c.execute("update pii.parent set phone = '9876511199' where parent_id = %s", (s["meera"],))
    assert opens(c) is None  # sent to the old number: ended by the change
    make(c, s, s["meera"], h=H2)
    assert opens(c, H2) == s["meera"]
    c.execute("update pii.parent set phone = null where parent_id = %s", (s["meera"],))
    assert opens(c, H2) is None
    refused(c, lambda: make(c, s, s["meera"], h="c" * 64))  # no number the school can send to


def test_a_parent_of_another_school_gets_no_link_here_and_that_schools_switch_is_its_own(school, monkeypatch):
    c, s = school
    switch(c, s["tenant"], True)
    there = fee_rows.a_fee_school(c, monkeypatch)
    fam = fee_rows.a_family(c, there)
    kiran = _parent(c, there, fam, "Kiran", "9876511103")
    refused(c, lambda: make(c, s, kiran))  # this school's switch, that school's parent
    refused(c, lambda: make(c, there, kiran))  # that school's switch is off
    switch(c, there["tenant"], True)
    make(c, there, kiran, h=H2)
    switch(c, s["tenant"], False)
    assert opens(c, H2) == kiran  # this school switching off does not end that school's link


def test_the_pay_pages_door_gives_the_familys_reference_and_only_its_own_family(school):
    c, s = school
    arjun = fee_rows.a_child(c, s, s["family"], "G3", first="Arjun")
    zoya = fee_rows.a_child(c, s, s["other_family"], "G2", first="Zoya")
    _charge(c, s, s["family"], arjun, "1st instalment", 75000, date(2020, 6, 15))
    _charge(c, s, s["other_family"], zoya, "1st instalment", 61000, date(2020, 6, 15))
    pay = c.execute("select pii.parent_pay(%s) as pay", (s["meera"],)).fetchone()["pay"]
    assert re.fullmatch(r"CS-[0-9A-F]{6}", pay["family_ref"])
    assert pay["family_ref"] == "CS-" + str(s["family"]).replace("-", "")[:6].upper()
    other = c.execute("select pii.parent_pay(%s) as pay", (s["asha"],)).fetchone()["pay"]
    assert other["family_ref"] != pay["family_ref"]
    text = str(pay)
    assert "Arjun" in text and "Zoya" not in text and "61000" not in text
    assert "9876511101" not in text and "screenshot" not in text  # no phone, no file id
    assert set(pay) == {"pay_to", "family_ref", "lines", "coming", "claims"}  # coming: ADR 0283


def test_neither_door_is_open_to_everyone_and_nobody_writes_the_table(school):
    c, _ = school
    for fn in ("pii.office_pay_link(uuid, uuid, text, text)", "pii.pay_link_parent(text)"):
        assert not c.execute(
            "select has_function_privilege('public', %s, 'execute') as ok", (fn,)
        ).fetchone()["ok"]
    roles = {
        r["rolname"]
        for r in c.execute(
            "select rolname from pg_roles where rolname in ('app_web', 'app_engine')"
        ).fetchall()
    }
    for role in roles:
        can = c.execute(
            "select has_table_privilege(%s, 'public.parent_pay_link', 'insert, update, delete, truncate') as ok",
            (role,),
        ).fetchone()["ok"]
        assert not can, role
    if "app_web" in roles:
        assert not c.execute(
            "select has_function_privilege('app_web', 'pii.office_pay_link(uuid, uuid, text, text)', 'execute') as ok"
        ).fetchone()["ok"]
        assert c.execute(
            "select has_function_privilege('app_web', 'pii.pay_link_parent(text)', 'execute') as ok"
        ).fetchone()["ok"]
    if "app_engine" in roles:
        assert c.execute(
            "select has_function_privilege('app_engine', 'pii.office_pay_link(uuid, uuid, text, text)', 'execute') as ok"
        ).fetchone()["ok"]


def test_a_switch_that_is_not_a_json_true_is_off_and_never_an_error(school):
    c, s = school
    for value in ('{"on": "true", "days": 14}', '{"on": 1}', '"on"', '{"on": null}'):
        c.execute(
            "insert into config (tenant_id, key, value) values (%s, 'fees.pay_link', %s::jsonb)"
            " on conflict (tenant_id, key) do update set value = excluded.value",
            (s["tenant"], value),
        )
        assert opens(c, "f" * 64) is None
        refused(c, lambda: make(c, s, s["meera"]))
    c.execute(
        'update config set value = \'{"on": true, "days": "a week"}\'::jsonb where tenant_id = %s and key = \'fees.pay_link\'',
        (s["tenant"],),
    )
    make(c, s, s["meera"])  # a days value that is not a number: at least one day, at most 14
    assert opens(c) == s["meera"]
