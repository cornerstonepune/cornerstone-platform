"""A payment claim's screenshot store (ticket #1136; ADR 0169): privacy. The file is named by the claim's screenshot id
alone, kept once, and only a photo or a PDF under 5 MB; a refusal's words name no id, family or reference. Every person
is made up; the transaction is rolled back and the files go to a folder of the test's own."""

import os
import uuid

import pytest

from engine.core import db
from engine.fees import claim_files
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
PDF = b"%PDF-1.7\n" + b"\x00" * 64
REF = "435912887104"


@pytest.fixture
def store(monkeypatch, tmp_path):
    monkeypatch.setattr(claim_files, "ROOT", tmp_path / "claims")
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        family = fee_rows.a_family(c, s)
        parent = c.execute(
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
            (s["tenant"], family),
        ).fetchone()["id"]
        yield c, parent, tmp_path / "claims"
        c.rollback()


def a_claim(c, parent):
    shot = uuid.uuid4()
    claim = c.execute(
        "select pii.parent_claim_payment(%s, 7200, date '2026-12-20', %s, %s) as id", (parent, REF, shot)
    ).fetchone()["id"]
    return claim, shot


def files(root):
    return sorted(p.name for p in root.iterdir()) if root.exists() else []


def said(no: claim_files.Refused, *secrets) -> None:
    for s in secrets:
        assert str(s) not in str(no), "a refusal's words name what it must not"


def test_the_file_is_named_by_the_screenshot_id_alone(store):
    c, parent, root = store
    claim, shot = a_claim(c, parent)
    claim_files.keep(c, claim, PNG, ".png")
    assert files(root) == [f"{shot}.png"]
    assert (root / f"{shot}.png").read_bytes() == PNG
    other, other_shot = a_claim(c, parent)
    claim_files.keep(c, other, JPG, ".JPEG")
    assert f"{other_shot}.jpg" in files(root)


def test_a_claim_keeps_one_file_and_it_is_never_overwritten(store):
    c, parent, root = store
    claim, shot = a_claim(c, parent)
    claim_files.keep(c, claim, PDF, ".pdf")
    with pytest.raises(claim_files.Refused) as no:
        claim_files.keep(c, claim, PNG, ".png")
    assert no.value.status == 409
    said(no.value, shot, claim, REF)
    assert files(root) == [f"{shot}.pdf"]
    assert (root / f"{shot}.pdf").read_bytes() == PDF


def test_no_file_without_its_claim(store):
    c, parent, root = store
    stranger = uuid.uuid4()
    with pytest.raises(claim_files.Refused) as no:
        claim_files.keep(c, stranger, PNG, ".png")
    assert no.value.status == 404
    said(no.value, stranger)
    assert files(root) == []


@pytest.mark.parametrize(
    "data, ext, status",
    [
        (b"not a screenshot", ".png", 415),  # named a photo, is not one
        (PNG, ".txt", 415),  # a photo's bytes under an ending that is not kept
        (PNG, "", 415),
        (b"", ".png", 415),
        (PNG + b"\x00" * (5 * 2**20), ".png", 413),  # over 5 MB
    ],
    ids=["not-a-photo", "txt-ending", "no-ending", "empty", "over-5-mb"],
)
def test_only_a_photo_or_a_pdf_under_5_mb(store, data, ext, status):
    c, parent, root = store
    claim, shot = a_claim(c, parent)
    with pytest.raises(claim_files.Refused) as no:
        claim_files.keep(c, claim, data, ext)
    assert no.value.status == status
    said(no.value, shot, claim, REF)
    assert files(root) == []
