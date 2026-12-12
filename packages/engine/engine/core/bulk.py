"""Uploading many rows at once from a spreadsheet (ADR 0220): a stock count, catalogue items, expense claims, curriculum
objectives and activities, each kind in its own `bulk_<kind>.py` and each row saved by the same function a person's one
form saves with, so an upload keeps every rule the form keeps.

Two steps, as the fees upload has (ADR 0151). `check` saves every row inside a transaction it always rolls back, so
each row is judged as it would really be saved, a later row seeing the rows before it (two counts of one item, a
claim that repeats one above it). `load` saves the rows the uploader kept in one transaction: every row is checked
again as it is saved, and one that no longer passes saves nothing at all, so a file is never half in. A row is one of
four things: `ready` (it saves as `goes` says), `choice` (the uploader must pick, such as an expense's category),
`already` (it repeats what is recorded; it saves only with `choice.anyway`) or `no` (it can't be saved, `why` says
what to change). A refusal of the whole file (`PermissionError` for who, `ValueError` for what) changes nothing."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

import psycopg

from engine.core import db

MOST_ROWS = 500

Row = dict[str, Any]
Verdict = dict[str, Any]


class Pending(Exception):
    """A row that waits on the uploader: `kind` is `choice` or `already`, `why` says what to decide, `extra` goes on
    the verdict (a suggested category, the choices to pick from)."""

    def __init__(self, kind: str, why: str, extra: Mapping[str, Any] | None = None) -> None:
        super().__init__(why)
        self.kind = kind
        self.why = why
        self.extra: dict[str, Any] = dict(extra or {})


class NotSaved(Exception):
    """`load` saved nothing because a row no longer passes; `verdicts` says which."""

    def __init__(self, verdicts: list[Verdict]) -> None:
        bad = next(v for v in verdicts if v["kind"] != "ready")
        super().__init__(f"Nothing was saved: row {bad['row']} no longer passes. Check the file again.")
        self.verdicts = verdicts


@dataclass(frozen=True)
class Kind:
    """One upload. `start(conn, staff_id, rows)` refuses a person who may not use it and returns what every row
    shares (their campuses, the suggestions for the whole file); `one(conn, shared, row)` saves one row and returns
    its verdict's words (`goes`, and anything more the screen shows), or raises `ValueError`, `PermissionError` or
    `Pending`. `hint(conn, staff_id, rows)`, when there is one, runs at `check` only and outside its rollback (a
    model's call is spent, and kept, whatever the rows do): its guess for a row goes on the row as `hint`. `load` has
    no hints: what the uploader kept comes back in `choice`."""

    name: str
    columns: tuple[str, ...]
    required: tuple[str, ...]
    start: Callable[[db.Conn, str, list[Row]], Any]
    one: Callable[[db.Conn, Any, Row], dict[str, Any]]
    hint: Callable[[db.Conn, str, list[Row]], dict[int, Any]] | None = None


def column(name: str) -> str:
    """A header as the uploader typed it → the column it names: `Kept in` and `kept_in` are one column."""
    return "_".join(name.strip().lower().replace("*", "").split())


def _row(kind: Kind, raw: Mapping[str, Any]) -> Row:
    cells = {
        column(str(k)): str(v if v is not None else "").strip()
        for k, v in dict(raw.get("cells") or {}).items()
    }
    return {
        "row": int(raw.get("row") or 0),
        "cells": {c: cells.get(c, "") for c in kind.columns},
        "choice": dict(raw.get("choice") or {}),
    }


def _one(conn: db.Conn, kind: Kind, shared: Any, row: Row) -> Verdict:
    said: Verdict = {"row": row["row"], "cells": row["cells"]}
    missing = [c for c in kind.required if not row["cells"].get(c)]
    if missing:
        return {**said, "kind": "no", "why": f"Fill in {' and '.join(missing)}."}
    try:
        with conn.transaction():
            done = kind.one(conn, shared, row)
    except Pending as wait:
        return {**said, **wait.extra, "kind": wait.kind, "why": wait.why}
    except (ValueError, PermissionError) as no:
        return {**said, "kind": "no", "why": str(no)}
    except (psycopg.errors.IntegrityError, psycopg.errors.DataError) as no:
        return {**said, "kind": "no", "why": f"The database refused this row ({no.diag.message_primary})."}
    return {**said, **done, "kind": "ready"}


def _rows(kind: Kind, rows: list[Mapping[str, Any]]) -> list[Row]:
    if not rows:
        raise ValueError("The file has no rows to save.")
    if len(rows) > MOST_ROWS:
        raise ValueError(f"More than {MOST_ROWS} rows: split the file.")
    return [_row(kind, r) for r in rows]


def _run(conn: db.Conn, kind: Kind, staff_id: str, kept: list[Row]) -> list[Verdict]:
    shared = kind.start(conn, staff_id, kept)
    return [_one(conn, kind, shared, r) for r in kept]


def counts(verdicts: list[Verdict]) -> dict[str, int]:
    """How many rows are of each kind, every kind named."""
    got = {"ready": 0, "choice": 0, "already": 0, "no": 0}
    for v in verdicts:
        got[v["kind"]] += 1
    return got


def check(conn: db.Conn, kind: Kind, staff_id: str, rows: list[Mapping[str, Any]]) -> dict[str, Any]:
    """Every row judged as it would be saved, and nothing kept. → `{rows: [verdict], counts}`."""
    kept = _rows(kind, rows)
    if kind.hint:
        hints = kind.hint(conn, staff_id, kept)
        for r in kept:
            r["hint"] = hints.get(r["row"])
    with conn.transaction(force_rollback=True):
        verdicts = _run(conn, kind, staff_id, kept)
    return {"rows": verdicts, "counts": counts(verdicts)}


def may(conn: db.Conn, kind: Kind, staff_id: str) -> bool:
    """Whether `staff_id` may use this upload at all, so the screen says so before a file is chosen: the kind's own
    `start` asked, inside a transaction it always rolls back."""
    try:
        with conn.transaction(force_rollback=True):
            kind.start(conn, staff_id, [])
    except PermissionError:
        return False
    return True


def load(conn: db.Conn, kind: Kind, staff_id: str, rows: list[Mapping[str, Any]]) -> dict[str, Any]:
    """Every row saved, or none (`NotSaved`). → `{rows: [verdict], counts}`, every verdict `ready`."""
    kept = _rows(kind, rows)
    with conn.transaction():
        verdicts = _run(conn, kind, staff_id, kept)
        if any(v["kind"] != "ready" for v in verdicts):
            raise NotSaved(verdicts)
    return {"rows": verdicts, "counts": counts(verdicts)}
