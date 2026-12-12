"""The upload screens' routes (ADR 0220, engine/api/routes/bulk.py): a check judges every row and keeps nothing, a load
saves every row or none, and each row keeps the rules its own form keeps. Every row here is made up. The site's calls
run on the test's own transaction, rolled back."""

import os
import uuid

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY = "test-engine-key"
H = {"X-Engine-Key": KEY}


@pytest.fixture
def engine(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", KEY)
    with db.connect() as conn:
        app.dependency_overrides[deps.get_conn] = lambda: conn
        try:
            with TestClient(app) as client:
                yield client, conn
        finally:
            app.dependency_overrides.clear()
            conn.rollback()


def _person(conn, name, role=None, campus="Gurukul"):
    sid, email = rows.a_member_of_staff(conn)
    conn.execute("update pii.staff set name = %s where staff_id = %s", (name, sid))
    conn.execute(
        "update staff set role_code = %s, campus_id = (select id from campus where name = %s) where id = %s",
        (role, campus, sid),
    )
    return email


def _item(conn, name, unit="box", category=None):
    code = f"MAT-R{uuid.uuid4().hex[:6]}"
    conn.execute(
        "insert into material_item (tenant_id, code, name, unit, category) values (%s, %s, %s, %s, %s)",
        (rows.tenant(conn), code, name, unit, category),
    )
    return code


def _rows(*cells):
    return [{"row": n, "cells": c} for n, c in enumerate(cells, start=2)]


def _post(client, kind, step, actor, sent):
    return client.post(f"/bulk/{kind}/{step}", headers=H, json={"actor": actor, "rows": sent})


def _moves(conn, code):
    return conn.execute(
        "select kind from stock_move where material_code = %s order by kind", (code,)
    ).fetchall()


def test_a_stock_count_is_checked_row_by_row_and_saved_whole(engine):
    client, conn = engine
    lead = _person(conn, "Ravi Joshi", "ops")
    chalk, crayons = _item(conn, "Zircon chalk"), _item(conn, "Zircon crayons")
    sent = _rows(
        {"Item": chalk, "Quantity": "40", "Minimum": "5"},
        {"item": "zircon crayons", "quantity": "12"},
        {"item": "Sparkle tape", "quantity": "6"},
        {"item": chalk, "quantity": "3"},
        {"item": "", "quantity": "1"},
    )
    got = _post(client, "stock", "check", lead, sent).json()
    assert got["counts"] == {"ready": 2, "choice": 0, "already": 0, "no": 3}
    first, second, missing, twice, blank = got["rows"]
    assert (first["kind"], first["goes"]) == (
        "ready",
        f"Counts 40 Zircon chalk ({chalk}) at Gurukul, minimum 5",
    )
    assert second["goes"] == f"Counts 12 Zircon crayons ({crayons}) at Gurukul"
    assert missing["why"] == "No item called Sparkle tape in the catalogue: add it there first."
    assert twice["why"] == f"{chalk} is counted twice at Gurukul in this file."
    assert blank["why"] == "Fill in item."
    assert _moves(conn, chalk) == []  # a check keeps nothing

    no = _post(client, "stock", "load", lead, sent)
    assert no.status_code == 409 and no.json()["detail"]["message"].startswith("Nothing was saved: row 4")
    assert _moves(conn, chalk) == []  # one row that fails saves none

    saved = _post(client, "stock", "load", lead, sent[:2])
    assert saved.status_code == 200 and saved.json()["counts"]["ready"] == 2
    assert [r["kind"] for r in _moves(conn, chalk)] == ["count", "minimum"]

    again = _post(client, "stock", "check", lead, _rows({"item": chalk, "quantity": "2"})).json()
    assert again["rows"][0]["kind"] == "no" and "Say why they differ" in again["rows"][0]["why"]
    reason = _rows({"item": chalk, "quantity": "2", "reason": "Used for Ojas"})
    assert _post(client, "stock", "check", lead, reason).json()["rows"][0]["kind"] == "ready"


def test_a_person_who_keeps_no_store_is_refused_the_whole_file(engine):
    client, conn = engine
    educator, chalk = _person(conn, "Asha Kulkarni"), _item(conn, "Zircon chalk")
    no = _post(client, "stock", "check", educator, _rows({"item": chalk, "quantity": "4"}))
    assert no.status_code == 403 and "do not keep a store" in no.json()["detail"]
    assert _post(client, "stock", "check", "nobody@school.invalid", _rows({"item": chalk})).status_code == 403
    assert _post(client, "nothing", "check", educator, []).status_code == 404
    assert _post(client, "stock", "check", _person(conn, "Ravi Joshi", "ops"), []).status_code == 422


def test_catalogue_rows_add_new_items_and_fill_only_empty_fields(engine):
    client, conn = engine
    coordinator = _person(conn, "Meera Rao", "coordinator")
    kept = _item(conn, "Zircon beads", "packet", "Teaching & activity materials (TLM)")
    conn.execute("update material_item set unit_value = 30 where code = %s", (kept,))
    sent = _rows(
        {"name": "Zircon beads", "unit": "packet", "kept_in": "Class", "price": "₹45"},
        {"name": "Zircon stapler", "unit": "piece", "category": "stationery & art supplies", "price": "120"},
        {"name": "Zircon thing", "unit": "piece"},
        {"name": "Zircon pins", "unit": "box", "code": "MAT-NONE"},
        {"name": "Zircon clips", "unit": "box", "category": "Stationery & art supplies", "kept_in": "attic"},
    )
    got = _post(client, "catalogue", "check", coordinator, sent).json()
    assert [r["kind"] for r in got["rows"]] == ["ready", "ready", "no", "no", "no"]
    assert got["rows"][0]["goes"] == f"Zircon beads ({kept}), kept in filled, price left as ₹30"
    assert got["rows"][1]["goes"].startswith("Adds Zircon stapler (MAT-") and got["rows"][1]["added"]
    assert "needs a category" in got["rows"][2]["why"]
    assert "no item MAT-NONE" in got["rows"][3]["why"]
    assert got["rows"][4]["why"] == "kept_in is class or school, not attic."
    assert conn.execute("select 1 from material_item where name = 'Zircon stapler'").fetchone() is None

    _post(client, "catalogue", "load", coordinator, sent[:2]).raise_for_status()
    beads = conn.execute("select home, unit_value from material_item where code = %s", (kept,)).fetchone()
    assert (beads["home"], float(beads["unit_value"])) == ("class", 30.0)
    stapler = conn.execute(
        "select category, unit_value, proposed_by is not null as by_a_person from material_item"
        " where name = 'Zircon stapler'"
    ).fetchone()
    assert (stapler["category"], float(stapler["unit_value"]), stapler["by_a_person"]) == (
        "Stationery & art supplies",
        120.0,
        True,
    )
    logged = conn.execute(
        "select op from change_log where table_name = 'material_item' and row_id = %s", (kept,)
    ).fetchall()
    assert [r["op"] for r in logged] == ["home"]


def test_only_a_coordinator_or_above_uploads_catalogue_items(engine):
    client, conn = engine
    educator = _person(conn, "Asha Kulkarni")
    no = _post(client, "catalogue", "check", educator, _rows({"name": "Zircon glue", "unit": "bottle"}))
    assert no.status_code == 403 and "or above may upload catalogue items" in no.json()["detail"]


def test_the_screen_asks_first_whether_a_person_may_use_an_upload(engine):
    client, conn = engine
    plain = _person(conn, "Placeholder Staff")
    said = client.post("/bulk/objectives/may", headers=H, json={"actor": plain})
    assert said.status_code == 200 and said.json() == {"may": False}
    assert client.post("/bulk/catalogue/may", headers=H, json={"actor": plain}).json() == {"may": False}
    assert client.post("/bulk/nothing/may", headers=H, json={"actor": plain}).status_code == 404
