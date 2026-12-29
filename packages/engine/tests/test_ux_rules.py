"""The educator's site is held to its rules (docs/ux-rules.md, goals/uxf-ux-foundation.yaml).

A page either keeps the rules by being built on the shared blocks (`Screen`, `DataTable`), or is named in
`workflows.json` under `ux.frozen`, with the rules it still breaks. The list only shrinks: a page that keeps a rule
must leave it (so it cannot grow back unseen), a page not on it must keep every rule, and CI's ratchet refuses a
commit that adds to it (`engine ratchet`). The rendered rules (a table past the row limit, an empty column, a count
that differs from the menu's, a line past the limit) are held by apps/web/tests/u51-ux-rules.spec.ts for every page
off the list; what a listed page shows depends on the rows in the database, so it is measured there, not frozen.
"""

import json
import re

from engine.core import db

APP = db.REPO_ROOT / "apps" / "web" / "app"
UX = json.loads((db.REPO_ROOT / "workflows.json").read_text())["ux"]
PURPOSE_MAX = int(
    re.search(r"PURPOSE_MAX = (\d+)", (db.REPO_ROOT / "apps/web/lib/ux-rules.ts").read_text())[1]
)
SOURCE_RULES = {"shell", "purpose", "table", "taglist", "filter", "status"}
WEB = db.REPO_ROOT / "apps" / "web"


def route(page):
    parts = [p for p in page.parent.relative_to(APP).parts if not (p.startswith("(") and p.endswith(")"))]
    return "/" + "/".join(parts)


def pages():
    """{route: the page's own source}: its page.tsx and the components beside it (not the routes below it)."""
    return {
        route(p): "\n".join(f.read_text() for f in sorted(p.parent.glob("*.tsx")) if f.name != "loading.tsx")
        for p in sorted(APP.rglob("page.tsx"))
        # the educator's site: sign-in, a parent's own pages (ADR 0147 item 16) and a parent's pay link (ADR 0227) are not built on its frame
        if p.relative_to(APP).parts[0] not in ("login", "parent", "pay")
    }


def broken(src):
    out = set()
    if "<Screen" not in src:
        out.add("shell")
    if any(len(m) > PURPOSE_MAX for m in re.findall(r'\b(?:sub|purpose)="([^"]*)"', src)):
        out.add("purpose")
    if "<table" in src:
        out.add("table")
    # a list of tags where a table belongs: filter or choice chips drawn by hand (a FilterBar draws its own)
    if re.search(r'className=\{?[`"]chip\b', src):
        out.add("taglist")
    # a long list with no filter row: a table with no FilterBar over it
    if ("<DataTable" in src or "<table" in src) and "<FilterBar" not in src:
        out.add("filter")
    # a status drawn by hand, in a colour with no icon: a StatusChip draws its icon with its word
    if re.search(r"<(Mark)?Pill\b", src):
        out.add("status")
    return out


def test_every_page_has_a_main_action_and_a_next_step_or_is_on_the_list():
    """`Screen` takes `action` and `next` as required props, so a page built on it has both."""
    bad = [r for r, s in pages().items() if "shell" in broken(s) and "shell" not in UX["frozen"].get(r, [])]
    assert not bad, (
        f"build these on Screen (components/app-frame.tsx) (a main action, a next-step link), or name them in ux.frozen: {bad}"
    )


def test_no_purpose_line_runs_past_the_limit_or_the_page_is_on_the_list():
    bad = [
        r for r, s in pages().items() if "purpose" in broken(s) and "purpose" not in UX["frozen"].get(r, [])
    ]
    assert not bad, f"the line under the title of {bad} is over {PURPOSE_MAX} characters: shorten it"


def test_no_hand_built_table_or_the_page_is_on_the_list():
    """A table is a `DataTable`: it holds the row limit, hides a column of zeros or dashes and is a list on a phone."""
    bad = [r for r, s in pages().items() if "table" in broken(s) and "table" not in UX["frozen"].get(r, [])]
    assert not bad, f"use DataTable on {bad}, or name them in ux.frozen"


def test_the_list_only_shrinks():
    seen = pages()
    for r, rules in UX["frozen"].items():
        assert r in seen, f"{r} is on ux.frozen but is not a page: take it off"
        assert set(rules) <= SOURCE_RULES, f"{r} names a rule that does not exist: {rules}"
        still = broken(seen[r])
        assert set(rules) == still, (
            f"{r} lists {sorted(rules)} but breaks {sorted(still)}: write down what it breaks now"
        )


def test_a_status_chip_always_draws_its_icon_with_its_word():
    """Never colour alone: the one chip has no way to draw a state without an icon."""
    chip = (WEB / "components/status-chip.tsx").read_text()
    assert "<Icon" in chip and "STATUS_ICONS" in chip, "StatusChip must draw an icon for every tone"
    tones = set(re.findall(r'tone: "(\w+)"', chip))
    assert tones <= {"ok", "wait", "act", "quiet"}, f"states map to green, amber, red or quiet only: {tones}"


def test_the_bar_is_sized_from_the_rules_and_the_search_is_compact():
    """The bar is 60 px high (ADR 0306, Uptimo's bar); every control in it is a tap tall (44 px for a thumb, 36 px with a mouse); the student
    search is about 240 px, never a strip."""
    rules = (WEB / "lib/ux-rules.ts").read_text()
    least = int(re.search(r"TOP_BAR_MIN_PX = (\d+)", rules)[1])
    height = int(re.search(r"BAR_HEIGHT_PX = (\d+)", rules)[1])
    search = int(re.search(r"SEARCH_PX = (\d+)", rules)[1])
    assert least == 36 and height == 60 and 200 <= search <= 280
    look = (WEB / "app/globals.css").read_text()
    frame = (WEB / "components/app-frame.tsx").read_text()
    assert "h-[var(--bar-h)]" in frame and f"--bar-h: {height}px;" in look, "the bar is 60 px high"
    box = (WEB / "components/frame/search-box.tsx").read_text()
    assert re.search(
        r"@media \(min-width: 768px\) and \(hover: hover\) and \(pointer: fine\) \{\s*:root \{\s*--tap: var\(--control\);",
        look,
    ), "only a wide screen with a mouse has the smaller controls; a thumb keeps 44 px"
    assert (
        "min-h-[var(--tap)]" in box
        and "min-[701px]:w-[var(--search-w)]" in box
        and f"--search-w: {search}px;" in look
    ), "the search is sized from the rules"
    # a bare flex-1 stretches the field across the bar; one behind the phone breakpoint is not the desktop's strip
    assert not re.search(r"(?<![\w:\]-])flex-1", box), "the search is a field, not a strip"


def test_a_filter_bar_has_every_part_the_pages_rely_on():
    bar = (WEB / "components/filter-bar.tsx").read_text()
    for part in ('role="search"', "data-filterbar", "data-active-filters", "Clear", 'type="search"'):
        assert part in bar, f"FilterBar lacks {part}"
