"""Hidden tests for #968: a fixed part of the day (a band) on the timetable and in the builder is drawn by one Card that keeps
its own padding. Read from the source, so they hold on any date: the band's Card is never `flush` (the way out of u90's padding
rule meant for a table or a picture), and no CSS rule on the band's Card takes a side of its padding to zero."""

import re
from pathlib import Path

import pytest

WEB = Path(__file__).resolve().parents[4] / "apps" / "web"
GRIDS = ["components/fortnight-grid.tsx", "app/(app)/timetable/build/cells.tsx"]
CSS = ["app/(app)/timetable/timetable.css", "components/blocks.css"]
BAND_CARD = re.compile(r"<Card\b[^>]*className=\"(b-band[\w-]*)\"[^>]*>")


def _band_cards(rel: str) -> list[tuple[str, str]]:
    return [(m.group(0), m.group(1)) for m in BAND_CARD.finditer((WEB / rel).read_text())]


@pytest.mark.parametrize("rel", GRIDS)
def test_a_band_is_drawn_by_a_card(rel):
    assert _band_cards(rel), (
        f'{rel}: no <Card className="b-band…"> left; a band\'s box is the one Card (test_design_scale.py)'
    )


@pytest.mark.parametrize("rel", GRIDS)
def test_a_band_card_is_never_flush(rel):
    flush = [tag for tag, _ in _band_cards(rel) if re.search(r"\bflush\b", tag)]
    assert not flush, f"{rel}: a band's Card is not a table or a picture; it keeps its padding: {flush}"


def _zero_paddings(cls: str) -> list[str]:
    bad = []
    for rel in CSS:
        for sel, body in re.findall(
            r"([^{}]+)\{([^{}]*)\}", re.sub(r"/\*.*?\*/", "", (WEB / rel).read_text(), flags=re.S)
        ):
            if not any(re.search(rf"\.{re.escape(cls)}(?![\w-])\s*$", s.strip()) for s in sel.split(",")):
                continue
            for prop, val in re.findall(r"(padding(?:-[a-z-]+)?)\s*:\s*([^;]+)", body):
                if any(v in ("0", "0px") for v in val.split()):
                    bad.append(f"{rel} {sel.strip()} {{ {prop}: {val.strip()} }}")
    return bad


@pytest.mark.parametrize("rel", GRIDS)
def test_no_rule_takes_the_band_cards_padding_to_zero(rel):
    bad = [b for _, cls in _band_cards(rel) for b in _zero_paddings(cls)]
    assert not bad, f"the band's Card loses its padding (u90 cardInsides): {bad}"
