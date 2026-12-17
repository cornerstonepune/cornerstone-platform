"""An Evaluation (ADR 0247, Nimish 17 Dec 2026): a fourth kind of paper, sat in class like a class assessment, kept as
its own kind so the term's evaluation is listed and named apart. Made by the maker, against the real schema, rolled back."""

from pathlib import Path

from engine.core import weeks
from engine.w2_print import maker
from tests.test_maker import BY, EASY, SECTION, WEEK, _text, conn, kids  # noqa: F401  (fixtures)


def test_an_evaluation_is_made_kept_and_printed_as_an_evaluation(conn, kids):  # noqa: F811
    picked = [kids["strong"], kids["weak"]]
    made = maker.make(conn, SECTION, picked, WEEK, "evaluation", "same", BY, EASY)
    rows = conn.execute(
        "select si.kind, si.section, si.week, si.pdf_path from sheet_instance si where si.qr_code = any(%s)",
        (made["qrs"],),
    ).fetchall()
    assert len(rows) == 2
    assert {(r["kind"], r["section"], r["week"]) for r in rows} == {("evaluation", SECTION, weeks.day(WEEK))}
    for r in rows:
        assert "Evaluation:" in _text(Path(r["pdf_path"]).read_bytes()), "the page says it is an evaluation"
