"""`engine family tidy`: make the family record the one list (ADR 0194 item 5). Dry run unless `apply`; one transaction;
counts and class labels only, never a name. A second run changes nothing."""

from typing import TypedDict

from engine.core import db


class Counts(TypedDict):
    daycare_children_made: int  # open daycare_only lines made into children
    classes_made: list[str]  # labels of the classes made, sorted
    children_enrolled: int  # graded children with no class, now in one
    children_moved: int  # children whose class or band disagreed with this year's programme
    junk_deleted: int  # inactive children nothing referenced


def run(conn: db.Conn, *, by: str, apply: bool) -> Counts:
    """#1296: see the ticket and ADR 0194."""
    raise NotImplementedError
