"""The words of a subject sheet as seeded, and how a core takes them (#1394; core/prompt_sheet.py is the rest).

The leaf both readers of the seed share: `skill_spec` (a SKILL.md that is a core) and `settings` (a prompt file that is
a core) compose their shared rows here, and `prompt_sheet` loads the same files as rows. It imports nothing of theirs.
"""

import functools
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from engine.core import db

SLOT = "{{sheet}}"
SHEETS = db.REPO_ROOT / "supabase" / "seed" / "sheets"
_FILE = re.compile(r"\A(?P<purpose>.+)\.v(?P<version>\d+)\.txt\Z")


class SheetError(Exception):
    """A core without its one slot, a sheet that holds a slot, or a sheet that is not there."""


@dataclass(frozen=True)
class Pin:
    """The sheet a core's shared prompt rows are made from: SKILL.md `sheet:`, a prompts.json entry's `sheet`."""

    subject: str
    version: int

    @classmethod
    def of(cls, seed: dict[str, Any]) -> "Pin":
        return cls(subject=str(seed["subject"]), version=int(seed["version"]))


def compose(core: str, sheet: str) -> str:
    """The prompt: the core with its one slot filled by the sheet."""
    if core.count(SLOT) != 1:
        raise SheetError(f"a core holds exactly one {SLOT} (this one holds {core.count(SLOT)})")
    if SLOT in sheet:
        raise SheetError(f"a sheet never holds {SLOT}")
    return core.replace(SLOT, sheet)


@functools.cache
def seeded(root: Path = SHEETS) -> tuple[dict[str, Any], ...]:
    """Every seeded sheet: {purpose, subject, version, text}, read once a process. The file's last newline is the file's,
    not the sheet's."""
    out: list[dict[str, Any]] = []
    for f in sorted(root.glob("*/*.txt")) if root.exists() else []:
        m = _FILE.match(f.name)
        if not m:
            raise SheetError(f"{f.relative_to(root)} is not <SUBJECT>/<purpose>.v<N>.txt")
        out.append(
            {
                "purpose": m["purpose"],
                "subject": f.parent.name,
                "version": int(m["version"]),
                "text": f.read_text().removesuffix("\n"),
            }
        )
    return tuple(out)


def seeded_text(pin: Pin, sheet_purpose: str, root: Path = SHEETS) -> str:
    """The seeded sheet `pin` names for `sheet_purpose` (a skill's writer purpose, or a prompt's own)."""
    for s in seeded(root):
        if (s["purpose"], s["subject"], s["version"]) == (sheet_purpose, pin.subject, pin.version):
            return str(s["text"])
    raise SheetError(f"no seeded sheet {pin.subject}/{sheet_purpose}.v{pin.version}")
