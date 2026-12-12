"""Expense claims from a spreadsheet (ADR 0220, core/bulk_expense.py): the category is suggested from the note, by the
school's own words first and the `expense_category` prompt only once it is active; a row nothing is sure of waits for a
pick; a claim already recorded waits for "Load anyway". Every row here is made up."""

import os

import pytest

from engine.adapters import llm
from engine.core import bulk, bulk_expense, db, expense_category
from engine.core import money_claims as mc
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
RULES = [
    {"category": "Repairs & maintenance", "words": ["repair", "fixed"]},
    {"category": "Repairs & maintenance", "subcategory": "Plumber", "words": ["plumber", "tap"]},
    {"category": "Printing & copying", "subcategory": "Printer upkeep", "words": ["printer repair", "toner"]},
    {"category": "Staff welfare & hospitality", "words": ["tea"]},
]


@pytest.fixture
def conn(tmp_path, monkeypatch):
    monkeypatch.setattr(mc, "ROOT", tmp_path)
    with db.connect() as c:
        yield c
        c.rollback()


@pytest.fixture
def keeper(conn):
    sid, _ = rows.a_member_of_staff(conn)
    conn.execute(
        "update staff set role_code = 'ops', campus_id = (select id from campus where name = 'Gurukul') where id = %s",
        (sid,),
    )
    return sid


def _file(*cells, **choices):
    base = {"date": "01-12-2026", "amount": "450", "vendor": "Zircon Traders", "note": "", "category": ""}
    return [
        {"row": n, "cells": base | c, "choice": choices.get(f"r{n}", {})}
        for n, c in enumerate(cells, start=2)
    ]


def _check(conn, sid, sent):
    return bulk.check(conn, bulk_expense.KIND, sid, sent)["rows"]


def test_the_words_of_a_note_pick_one_category_and_its_subcategory():
    assert expense_category.by_words(RULES, "Plumber fixed the tap in the washroom") == {
        "category": "Repairs & maintenance",
        "subcategory": "Plumber",
        "sure": True,
        "by": "words",
    }
    # "repair" inside "printer repair" counts for nothing: one category is named
    printer = expense_category.by_words(RULES, "Printer repair at the office")
    assert printer and (printer["category"], printer["subcategory"], printer["sure"]) == (
        "Printing & copying",
        "Printer upkeep",
        True,
    )
    two = expense_category.by_words(RULES, "tea for the plumber")
    assert two and two["sure"] is False  # two categories named: offered, not sure
    assert expense_category.by_words(RULES, "repaint") is None  # whole words only
    assert expense_category.by_words(RULES, "misc items") is None


def test_a_clear_note_is_filed_with_the_suggested_category(conn, keeper):
    sent = _file({"note": "Plumber fixed the tap in the washroom", "vendor": "Zircon Plumbing"})
    [row] = _check(conn, keeper, sent)
    assert row["kind"] == "ready"
    assert (row["category"], row["subcategory"]) == ("Repairs & maintenance", "Plumber")
    assert row["goes"] == (
        "Files a claim of ₹450 to Zircon Plumbing on 1 Dec 2026, Repairs & maintenance › Plumber"
        " (suggested from the note), Gurukul"
    )
    assert mc.my_claims(conn, keeper) == []  # a check keeps nothing

    picked = {"r2": {"category": row["category"], "subcategory": row["subcategory"]}}
    bulk.load(conn, bulk_expense.KIND, keeper, _file(sent[0]["cells"], **picked))
    [claim] = mc.my_claims(conn, keeper)
    assert (claim["category"], claim["vendor"], claim["status"]) == (
        "Repairs & maintenance",
        "Zircon Plumbing",
        "submitted",
    )


def test_a_vague_note_waits_for_the_uploaders_pick(conn, keeper):
    sent = _file({"note": "misc items for the office"})
    [row] = _check(conn, keeper, sent)
    assert row["kind"] == "choice" and row["why"].startswith("Pick the category")
    assert "Housekeeping & hygiene" in row["options"]
    with pytest.raises(bulk.NotSaved):
        bulk.load(conn, bulk_expense.KIND, keeper, sent)
    assert mc.my_claims(conn, keeper) == []
    chosen = _file(sent[0]["cells"], r2={"category": "Housekeeping & hygiene"})
    assert _check(conn, keeper, chosen)[0]["kind"] == "ready"
    bulk.load(conn, bulk_expense.KIND, keeper, chosen)
    assert [c["category"] for c in mc.my_claims(conn, keeper)] == ["Housekeeping & hygiene"]


def test_a_typed_category_wins_and_bad_cells_are_refused_in_words(conn, keeper):
    sent = _file(
        {"note": "Plumber fixed the tap", "category": "printing & copying"},
        {"note": "chalk", "category": "Snacks"},
        {"note": "chalk", "category": "Stationery & art supplies", "date": "31-31-2026"},
        {"note": "chalk", "category": "Stationery & art supplies", "amount": "Rs abc"},
        {
            "note": "chalk",
            "category": "Stationery & art supplies",
            "amount": "₹1,250.50",
            "date": "2 Dec 2026",
        },
        {"note": "", "category": "Stationery & art supplies"},
    )
    typed, unknown, date, amount, fine, blank = _check(conn, keeper, sent)
    assert typed["kind"] == "ready" and "Printing & copying," in typed["goes"]
    assert "suggested" not in typed["goes"]
    assert unknown["why"] == "Snacks is not a category of the school."
    assert date["why"] == "31-31-2026 is not a date: write it as 03-12-2026."
    assert amount["why"] == "Rs abc is not an amount in rupees."
    assert fine["kind"] == "ready" and "₹1,250.50 to Zircon Traders on 2 Dec 2026" in fine["goes"]
    assert blank["why"] == "Fill in note."


def test_a_claim_already_recorded_waits_for_load_anyway(conn, keeper):
    mc.submit_claim(
        conn, keeper, "450", bulk_expense.day("01-12-2026"), "zircon traders", "Printing & copying", "Gurukul"
    )
    cells = {"note": "toner", "category": "Printing & copying"}
    first, again = _check(
        conn, keeper, _file(cells, {"note": "toner", "category": "Printing & copying", "amount": "90"})
    )
    assert first["kind"] == "already" and first["why"] == (
        "A claim of ₹450 to Zircon Traders on 1 Dec 2026 is already recorded."
    )
    assert again["kind"] == "ready"
    anyway = _file(cells, r2={"anyway": True})
    assert _check(conn, keeper, anyway)[0]["kind"] == "ready"
    # two rows alike in one file: the second waits too
    twin = {"note": "toner", "category": "Printing & copying", "amount": "75"}
    assert [r["kind"] for r in _check(conn, keeper, _file(twin, twin))] == ["ready", "already"]


def test_the_model_is_asked_only_for_what_the_words_leave_unsure(conn):
    asked = []

    def ask(sent):
        asked.extend(sent)
        return [
            {"n": 3, "category": "Housekeeping & hygiene", "subcategory": "Nonsense", "sure": True},
            {"n": 4, "category": "Not a category", "subcategory": None, "sure": True},
        ]

    sent = [
        {"n": 2, "vendor": "Zircon Plumbing", "note": "plumber fixed the tap"},
        {"n": 3, "vendor": "Zircon Mart", "note": "odds and ends"},
        {"n": 4, "vendor": "Zircon Mart", "note": "other odds"},
    ]
    got = expense_category.suggest(conn, sent, ask)
    assert [a["n"] for a in asked] == [3, 4]
    assert got[2]["by"] == "words" and got[3] == {
        "category": "Housekeeping & hygiene",
        "subcategory": None,  # not offered under it
        "sure": True,
        "by": "model",
    }
    assert 4 not in got  # a category the school does not list is no guess

    def down(_):
        raise llm.LLMError("no model today")

    assert set(expense_category.suggest(conn, sent, down)) == {2}
    # inactive prompt and no ask given: the model is not called at all
    assert set(expense_category.suggest(conn, sent)) == {2}
