"""The school's documents in the database (supabase/migrations/20270422090000_documents.sql, ADR 0235): who opens a
document (all staff by default, or only the roles it names, and always whoever keeps the documents), who may add or
change one (right `documents`), a file never changed (a new file is a new version), and the website's role writing
neither table but through the doors. Rows are made up and rolled back."""

import os
import uuid

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PDF = b"%PDF-1.4\n% a made-up fee structure\n%%EOF\n"


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


def person(c, role):
    return rows.a_person(c, f"doc-{role}-{uuid.uuid4().hex[:6]}@cornerstone.test", role=role)


def as_(c, who):
    rows.asking_as(c, who)


def add(c, title="Fee structure 2027-28", roles=(), body=PDF):
    return c.execute(
        "select public.document_add(%s, 'Fees', '2027-28', 'For new admissions', %s, 'fees.pdf', 'application/pdf', %s) as id",
        (title, list(roles), body),
    ).fetchone()["id"]


def listed(c):
    return {r["title"] for r in c.execute("select title from public.documents_list()").fetchall()}


def test_a_keeper_adds_a_document_and_every_member_of_staff_opens_it(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    as_(c, coordinator)
    doc = add(c)
    as_(c, educator)
    assert "Fee structure 2027-28" in listed(c)
    v = c.execute("select version_id from public.document_versions(%s)", (doc,)).fetchone()["version_id"]
    got = c.execute("select * from public.document_file(%s)", (v,)).fetchone()
    assert (got["file_name"], got["mime"], bytes(got["body"])) == ("fees.pdf", "application/pdf", PDF)


def test_someone_without_the_right_cannot_add_change_or_remove(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    as_(c, coordinator)
    doc = add(c)
    as_(c, educator)
    for call, args in (
        ("select public.document_add('x', 'Fees', null, null, '{}', 'a.pdf', 'application/pdf', %s)", (PDF,)),
        ("select public.document_replace(%s, 'b.pdf', 'application/pdf', %s)", (doc, PDF)),
        ("select public.document_set(%s, 'y', 'Fees', null, null, '{}')", (doc,)),
        ("select public.document_remove(%s)", (doc,)),
    ):
        c.execute("savepoint s")
        with pytest.raises(psycopg.errors.RaiseException, match="keeps the documents"):
            c.execute(call, args)
        c.execute("rollback to savepoint s")


def test_a_document_kept_to_roles_opens_only_for_them_and_the_keepers(c):
    coordinator, educator, office = person(c, "coordinator"), person(c, "educator"), person(c, "office")
    as_(c, coordinator)
    doc = add(c, "Salary policy", roles=["head"])
    v = c.execute("select version_id from public.document_versions(%s)", (doc,)).fetchone()["version_id"]
    assert "Salary policy" in listed(c)  # a keeper opens every document
    as_(c, educator)
    assert "Salary policy" not in listed(c)
    assert c.execute("select * from public.document_file(%s)", (v,)).fetchone() is None
    assert c.execute("select * from public.document_versions(%s)", (doc,)).fetchone() is None
    as_(c, office)  # the office keeps the documents
    assert "Salary policy" in listed(c)


def test_a_new_file_is_a_new_version_and_a_file_is_never_changed(c):
    as_(c, person(c, "owner"))
    doc = add(c)
    assert (
        c.execute(
            "select public.document_replace(%s, 'fees-v2.pdf', 'application/pdf', %s) as n", (doc, PDF + b" ")
        ).fetchone()["n"]
        == 2
    )
    ns = [r["n"] for r in c.execute("select n from public.document_versions(%s)", (doc,)).fetchall()]
    assert ns == [2, 1]
    c.execute("savepoint s")
    with pytest.raises(psycopg.errors.RaiseException, match="never changed"):
        c.execute("update document_version set file_name = 'other.pdf' where document_id = %s", (doc,))
    c.execute("rollback to savepoint s")
    with pytest.raises(psycopg.errors.RaiseException, match="never changed"):
        c.execute("delete from document_version where document_id = %s", (doc,))


def test_a_removed_document_leaves_the_list_and_its_files_stay(c):
    as_(c, person(c, "founder"))
    doc = add(c, "Old calendar")
    c.execute("select public.document_remove(%s)", (doc,))
    assert "Old calendar" not in listed(c)
    assert (
        c.execute("select count(*) as n from document_version where document_id = %s", (doc,)).fetchone()["n"]
        == 1
    )


def test_words_and_roles_are_checked(c):
    as_(c, person(c, "coordinator"))
    for title, year, roles, words in (
        ("", None, [], "give the document a title"),
        ("A", "2027", [], "reads like 2027-28"),
        ("A", None, ["no_such_role"], "not one of the school"),
    ):
        c.execute("savepoint s")
        with pytest.raises(psycopg.errors.RaiseException, match=words):
            c.execute(
                "select public.document_add(%s, 'Fees', %s, null, %s, 'a.pdf', 'application/pdf', %s)",
                (title, year, roles, PDF),
            )
        c.execute("rollback to savepoint s")


def test_the_website_writes_neither_table_but_through_the_doors(c):
    if not c.execute("select 1 from pg_roles where rolname = 'app_web'").fetchone():
        pytest.skip("no app_web role in this database")
    for table in ("public.document", "public.document_version"):
        for right in ("INSERT", "UPDATE", "DELETE"):
            assert not c.execute(
                "select has_table_privilege('app_web', %s, %s) as ok", (table, right)
            ).fetchone()["ok"]
