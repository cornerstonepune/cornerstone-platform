"""`engine family import`: the children file into the family record (docs/loop/notes/school-os.md §2, ADR 0143).

The file is the school's export (`private/children-details.csv`, never in git): a heading row, then one row a child. It
is read by code only; what this prints is counts and file row numbers, never a name, a phone, an email or a date.
Written to run twice: a second run of the same file changes nothing."""

from pathlib import Path
from typing import TypedDict

from engine.core import db

HEADING_ROW = 5  # the export puts four lines of title above the headings
# the headings this reads, as the export writes them; a missing one stops the import before anything is written
CHILD = ("Child First Name", "Child Last Name", "Birthday", "Programs", "Date of Joining")
# each parent's headings: "<p> First Name", "<p> Last Name", "<p> Email", "<p> Mobile", "<p> Relation"
PARENTS = ("Parent1", "Parent2", "Guardian")


class Counts(TypedDict):
    rows: int  # children in the file
    families: int  # families the file forms
    families_new: int
    parents_new: int
    children_matched: int  # existing children found by name
    children_new: int
    placed_next_year: int  # children with next year's programme after the run
    exceptions: dict[str, int]  # open exceptions by reason after the run
    exception_rows: list[int]  # the file rows on the exceptions list (rows the office can look up), ascending
    dates_unread: int  # birthdays and joining dates the import could not read (kept blank, never guessed)


def load(conn: db.Conn, path: Path, *, by: str, dry_run: bool = False) -> Counts:
    """Reads the file at `path` into the record of the school `db.tenant_slug()` names, in one transaction on `conn`,
    rolled back when `dry_run`. `by` is recorded as `recorded_by` / who did it. See ADR 0143 for every rule."""
    raise NotImplementedError
