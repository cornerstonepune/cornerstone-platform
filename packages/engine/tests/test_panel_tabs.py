"""A form in a side panel keeps its "Saved" message (23 Dec 2026).

The server sends a part of a page as a reference once the page's payload passes a size. `Children.toArray` names a reference by its
place and the same part sent whole by its own key, so a save that made the page a little longer rebuilt the panel's tab: the form
closed and its message was lost, though the save was stored. Website code that draws what a server page hands it never renames it.
"""

import re

from engine.core import db

WEB = db.REPO_ROOT / "apps" / "web"


def test_no_client_part_renames_what_the_server_sent():
    files = [p for d in ("app", "components", "lib") for p in (WEB / d).rglob("*.tsx")]
    assert files
    bad = []
    for path in files:
        code = re.sub(r"//[^\n]*|/\*.*?\*/", "", path.read_text(encoding="utf-8"), flags=re.S)
        if re.search(r"\bChildren\.(toArray|map)\s*\(|\bcloneElement\s*\(", code):
            bad.append(str(path.relative_to(WEB)))
    assert not bad, f"draw the children as they were given, in {bad}"
