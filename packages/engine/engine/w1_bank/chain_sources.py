"""The chain's one source loader (ADRs 0128, 0129): a published list or the school's syllabus goes into
`framework_statement` exactly as written, with its place, and nothing else ever writes a source.

from_grid  a tab's cells (a CSV download or the Sheets API's values) -> the one format, by a seeded layout, no judgement
load       the one format -> rows; a second load changes nothing; a line the source no longer holds is reported, never
           deleted or changed. Rows are upserted by `frameworks.STATEMENT`, the statement loader that already exists.
The format is supabase/seed/sources/README.md.
"""

from dataclasses import dataclass, field
from typing import Any

from engine.core import db

Source = dict[
    str, Any
]  # the one format: {"framework": {...}, "level": "G1", "rows": [{"subject", "kind", "text", ...}]}


@dataclass
class Report:
    added: list[str] = field(default_factory=list)  # codes new to the database
    changed: list[str] = field(default_factory=list)  # codes whose place (ord, parent, note) moved
    unchanged: int = 0
    vanished: list[str] = field(default_factory=list)  # of the source's level and subjects, no longer in it


def code_of(level: str, subject: str, chain: list[str], text: str) -> str:
    """A row's code when the source prints none: `<level>.<subject>.<first 10 hex of sha256 of the parents' texts and
    its own, joined by ' | '>` (ADR 0129, decision 2)."""
    raise NotImplementedError


def from_grid(grid: list[list[str]], layout: dict[str, Any], level: str) -> Source:
    """A tab's cells, row by row, into the one format. `layout` (seeded, supabase/seed/sources/README.md) names the tab,
    the column of the subject heading, the unit number, the unit and the lines, the bullet mark, and the term pattern.
    A subject heading row starts that subject; a term row a `strand`; a unit row a `substrand` (printed_code = its
    number) and one `learning_objective` per bullet, in order, words exactly as written (outer spaces and the bullet
    mark removed, nothing else). The framework is the layout's. A row no rule matches (a title, the header row, an
    empty row) is never dropped silently: the result's "skipped" lists it as [its row number, its cells]."""
    raise NotImplementedError


def load(conn: db.Conn, t: db.Id, source: Source) -> Report:
    """Puts the framework and every row in; reports what it added, moved and found vanished."""
    raise NotImplementedError
