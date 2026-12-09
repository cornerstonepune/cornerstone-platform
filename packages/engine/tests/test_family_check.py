"""`engine family check`: each sentence of slice family-record, read from a database (engine/family/check.py). A school
made for the test, made-up people, rolled back. A check must fail on an empty school: an empty live database never
passes for done."""

import os
import uuid

import pytest

from engine.core import db
from engine.family import check
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def test_live_reads_only_a_database_that_is_not_this_machine(monkeypatch):
    monkeypatch.delenv(check.LIVE_ENV, raising=False)
    with pytest.raises(RuntimeError):
        check.url(True, None)
    for local in ("postgresql://u:p@127.0.0.1:54329/schoolos", "postgresql://u:p@localhost/x"):
        monkeypatch.setenv(check.LIVE_ENV, local)
        with pytest.raises(RuntimeError):
            check.url(True, None)
    monkeypatch.setenv(check.LIVE_ENV, "postgresql://u:p@db.example.supabase.co:5432/postgres")
    assert (
        check.url(True, "postgresql://u:p@127.0.0.1/other")
        == "postgresql://u:p@db.example.supabase.co:5432/postgres"
    )
    assert check.url(False, "postgresql://u:p@127.0.0.1/other") == "postgresql://u:p@127.0.0.1/other"


def _one(c, sql, *args):
    return c.execute(sql, args).fetchone()["id"]


@pytest.fixture
def school(monkeypatch):
    """This year and next; one family of two children (brother and sister), a mother with a phone, both placed for
    next year by the rule."""
    with db.connect() as c:
        slug = f"f1c-{uuid.uuid4().hex[:8]}"
        t = _one(c, "insert into tenant (slug, name) values (%s, 'F1 check') returning id", slug)
        monkeypatch.setenv("TENANT_SLUG", slug)
        this = rows.this_year(c, t)
        nxt = _one(
            c,
            "insert into academic_year (tenant_id, label, starts_on, ends_on) select tenant_id, to_char(ends_on + 1, 'YYYY') || '-' || to_char(ends_on + 366, 'YY'), ends_on + 1,"
            " ends_on + 365 from academic_year where id = %s returning id",
            this,
        )
        camp = _one(c, "select id from campus where tenant_id = %s and name = 'Gurukul'", t)
        fam = _one(c, "insert into family (tenant_id) values (%s) returning id", t)
        par = _one(
            c,
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
            t,
            fam,
        )
        c.execute(
            "insert into pii.parent (tenant_id, parent_id, first_name, phone) values (%s, %s, 'Made', '9000000001')",
            (t, par),
        )
        kids = []
        for band, nxt_grade in (("G2", "G3"), ("K2", "G1")):
            kid = _one(c, "insert into child (tenant_id, band) values (%s, %s) returning id", t, band)
            c.execute(
                "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)", (kid, t, fam)
            )
            c.execute(
                "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, intake,"
                " set_by, recorded_by) values (%s, %s, %s, %s, %s, 'continuing', 'rule', 'a test')",
                (t, kid, nxt, nxt_grade, camp),
            )
            # this year too, in a class of its grade (ADR 0194: the sentence `records`)
            c.execute(
                "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, intake,"
                " set_by, recorded_by) values (%s, %s, %s, %s, %s, 'continuing', 'file', 'a test')",
                (t, kid, this, band, camp),
            )
            cls = _one(
                c,
                "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section, label)"
                " values (%s, %s, %s, %s, 'A', %s) returning id",
                t,
                camp,
                this,
                band,
                band,
            )
            c.execute("select enrol_child(%s, %s, '1', current_date - 30, 'a test')", (kid, cls))
            kids.append(kid)
        yield {"c": c, "t": t, "fam": fam, "camp": camp, "next": nxt, "kids": kids}
        c.rollback()


def _verdicts(c):
    return {n: check.run(c, n) for n in check.NAMES}


def test_a_whole_family_record_passes_every_sentence_and_prints_counts_only(school):
    got = _verdicts(school["c"])
    for name, (ok, line) in got.items():
        assert ok, line
        assert line.startswith(f"PASS {name}: "), line
        assert "Made" not in line and "9000000001" not in line


def test_an_empty_school_passes_nothing(monkeypatch):
    with db.connect() as c:
        slug = f"f1e-{uuid.uuid4().hex[:8]}"
        c.execute("insert into tenant (slug, name) values (%s, 'F1 empty')", (slug,))
        monkeypatch.setenv("TENANT_SLUG", slug)
        for name, (ok, line) in _verdicts(c).items():
            assert not ok and line.startswith(f"FAIL {name}: "), line
        c.rollback()


def test_a_child_with_no_family_and_no_list_line_fails_its_sentences(school):
    c, t = school["c"], school["t"]
    _one(c, "insert into child (tenant_id, band) values (%s, 'G1') returning id", t)
    got = _verdicts(c)
    assert not got["one-family"][0] and not got["exceptions-listed"][0]
    assert got["parent-phone"][0] and got["siblings-linked"][0]


def test_a_family_with_no_phone_fails_and_a_child_not_placed_must_be_listed(school):
    c, t = school["c"], school["t"]
    c.execute("update pii.parent set phone = null where tenant_id = %s", (t,))
    c.execute("delete from year_programme where child_id = %s", (school["kids"][0],))
    got = _verdicts(c)
    assert not got["parent-phone"][0]
    assert not got["next-year"][0] and not got["exceptions-listed"][0]
    c.execute(
        "insert into pii.family_exception (tenant_id, family_id, child_id, first_name, reason)"
        " values (%s, %s, %s, 'Made', 'top_grade')",
        (t, school["fam"], school["kids"][0]),
    )
    got = _verdicts(c)
    assert got["next-year"][0] and got["exceptions-listed"][0]


def test_an_unknown_check_is_refused(school):
    with pytest.raises(KeyError):
        check.run(school["c"], "no-such-sentence")
