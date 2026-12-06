"""`engine family check <name>`: each sentence of slice `family-record` (scoreboard.json), read from a database.

`loop scoreboard` runs these with `--live`: a line is LIVE only when its check reads the live database and passes. Each
prints one line, `PASS <name>: <counts>` or `FAIL <name>: <counts>`, never a name of a person."""

from collections.abc import Callable

from engine.core import db

LIVE_ENV = "LIVE_DATABASE_URL"

# name → the check: (passed, the counts it read, in words). The names are scoreboard.json's.
CHECKS: dict[str, Callable[[db.Conn], tuple[bool, str]]] = {}
NAMES = ("one-family", "parent-phone", "siblings-linked", "next-year", "exceptions-listed")


def url(live: bool, given: str | None) -> str:
    """The database to read. `live`: the address in LIVE_DATABASE_URL, refused (RuntimeError) when it is unset or names
    this machine (127.0.0.1, localhost): a local copy must never pass for live. Else `given`, else DATABASE_URL."""
    raise NotImplementedError


def run(conn: db.Conn, name: str) -> tuple[bool, str]:
    """→ (passed, the line to print) for the check called `name`; an unknown name raises KeyError."""
    raise NotImplementedError
