"""The statements a framework's gaps are counted over (ADR 0195, #1346): one reading for goal a8 and `stmt-gaps`."""

from typing import Any, cast

from engine.core import db, settings


def _mapped(conn: db.Conn) -> dict[str, list[str]]:
    """`stmt.band_level`: {grade: the levels it holds}."""
    return cast("dict[str, list[str]]", settings.config(conn, "stmt.band_level") or {})


def scope_grades(conn: db.Conn) -> list[str]:
    """The grades whose objectives hold statements: `curriculum.scope` grades (every `stmt.band_level` band if none)."""
    scope = cast("dict[str, Any]", settings.config(conn, "curriculum.scope") or {})
    return cast("list[str]", scope.get("grades")) or list(_mapped(conn))


def scoped_levels(conn: db.Conn, rule: dict[str, Any]) -> list[str]:
    """A framework's `stmt.scope` levels that some in-scope grade maps to in `stmt.band_level`. A level outside them
    (Stage 5, only widening G4's links) is never a gap."""
    mapped = _mapped(conn)
    allowed = {lv for g in scope_grades(conn) for lv in mapped.get(g) or []}
    return [lv for lv in cast("list[str]", rule.get("levels") or []) if lv in allowed]


def reasons(conn: db.Conn, prefix: str) -> list[str]:
    """The codes after `prefix` of every setting that starts with it and has a reason written: a blank value is none."""
    return [
        k.removeprefix(prefix)
        for k, v in settings.every(conn, prefix).items()
        if (v.strip() if isinstance(v, str) else v)
    ]
