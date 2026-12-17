"""A paper's own name (ADR 0249, Nimish 17 Dec 2026): an educator may name a paper themselves, and that name, not the kind's,
prints at its top and stays with it, so an edit prints it again. Made by the maker, against the real schema, rolled back."""

from pathlib import Path

import pytest

from engine.w2_print import focus_paper, maker
from tests.test_maker import BY, EASY, SECTION, WEEK, _text, conn, kids  # noqa: F401  (fixtures)


def test_the_heading_says_the_own_name_in_place_of_the_kind():
    title, label = focus_paper.heading(
        "assessment", ["Adding"], "Asha", "chosen by their educator", "Unit 3 check-in"
    )
    assert title == "Unit 3 check-in: Adding"
    assert "Unit 3 check-in" in label and "Class assessment" not in title
    assert (
        focus_paper.heading("assessment", ["Adding"], "Asha", "chosen by their educator")[0]
        == "Class assessment: Adding"
    )


def test_an_own_name_is_one_tidy_line_or_refused():
    assert focus_paper.own_title("  Unit 3\n check-in ") == "Unit 3 check-in"
    assert focus_paper.own_title("   ") is None
    assert focus_paper.own_title(None) is None
    with pytest.raises(ValueError, match="at most"):
        focus_paper.own_title("x" * (focus_paper.OWN_TITLE_MAX + 1))


def test_a_paper_made_with_its_own_name_prints_it_and_keeps_it(conn, kids):  # noqa: F811
    made = maker.make(
        conn, SECTION, [kids["strong"]], WEEK, "assessment", "same", BY, EASY, title="Unit 3 check-in"
    )
    [r] = conn.execute(
        "select kind, key ->> 'title' as title, pdf_path from sheet_instance where qr_code = any(%s)",
        (made["qrs"],),
    ).fetchall()
    assert r["kind"] == "assessment"
    assert r["title"] == "Unit 3 check-in"
    text = _text(Path(r["pdf_path"]).read_bytes())
    assert "Unit 3 check-in:" in text
    assert "Class assessment:" not in text
