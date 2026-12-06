"""Reading a child's programme from the children file, proposing next year's, and grouping rows into families.

Pure: no database. The words, the grades' order and the campuses come in as data (the seeded `programme_word` rows and
`grade.ord`), so nothing structural is in code (ADR 0143 items 1 to 4)."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

# why a child goes on the exceptions list; the same words as pii.family_exception.reason
DAYCARE_ONLY = "daycare_only"
TOP_GRADE = "top_grade"
UNKNOWN = "unknown_programme"
TWO_GRADES = "two_grades"
NO_CAMPUS = "no_campus"


@dataclass(frozen=True)
class Word:
    """One `programme_word` row: a grade at a campus (campus is the campus's name), or daycare."""

    grade: str | None
    campus: str | None
    daycare: bool


@dataclass(frozen=True)
class Placed:
    grade: str
    campus: str
    daycare: bool


@dataclass(frozen=True)
class Unplaced:
    reason: str


def read(text: str, words: Mapping[str, Word]) -> Placed | Unplaced:
    """The programme a "Programs" text names. The text is words separated by commas; spaces around a word are ignored
    and empty pieces skipped. Exactly one grade (one or more words naming the same grade at the same campus) → Placed,
    daycare true when any word is daycare. A word not in `words` → UNKNOWN, whatever else is there. No grade word → DAYCARE_ONLY
    if a daycare word is there, else UNKNOWN (an empty text). Two different grades or campuses → TWO_GRADES."""
    raise NotImplementedError


def next_year(now: Placed, order: Mapping[str, int], words: Mapping[str, Word]) -> Placed | Unplaced:
    """Next year's programme for a child in `now`: the grade whose order is one more than `now.grade`'s. The campuses
    that offer it are the campuses of the words naming that grade. None (or no grade with that order) → TOP_GRADE.
    `now.campus` among them → that campus; else exactly one → that one; else NO_CAMPUS. Daycare is carried as it is."""
    raise NotImplementedError


def phone(raw: str) -> str | None:
    """A mobile number as ten digits: every non-digit dropped, then a leading 91 or 0 dropped when that leaves ten
    digits. Anything else (empty, too short, too long) → None."""
    raise NotImplementedError


def families(phones: Sequence[Sequence[str | None]]) -> list[list[int]]:
    """Rows joined into families: `phones[i]` is row i's parents' numbers (None for a blank). Two rows sharing any
    number are one family, and so on through a chain (ADR 0143 item 1). → each family's row indexes, ascending, families
    ordered by their first row. A row with no number at all is a family alone."""
    raise NotImplementedError
