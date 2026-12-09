"""The statements a framework's gaps are counted over (ADR 0195, #1346): one reading for goal a8 and `stmt-gaps`."""

from engine.core import db, settings


def scope_grades(conn: db.Conn) -> list[str]:
    """The grades whose objectives hold statements: `curriculum.scope` grades (every `stmt.band_level` band if none)."""
    return (settings.config(conn, "curriculum.scope") or {}).get("grades") or list(
        settings.config(conn, "stmt.band_level") or {}
    )


def scoped_levels(conn: db.Conn, rule: dict) -> list[str]:
    """A framework's `stmt.scope` levels that some in-scope grade maps to in `stmt.band_level`. A level outside them
    (Stage 5, only widening G4's links) is never a gap."""
    mapped = settings.config(conn, "stmt.band_level") or {}
    allowed = {lv for g in scope_grades(conn) for lv in mapped.get(g) or []}
    return [lv for lv in rule.get("levels") or [] if lv in allowed]


def reasons(conn: db.Conn, prefix: str) -> list[str]:
    """The codes after `prefix` of every setting that starts with it and has a reason written: a blank value is none."""
    return [
        k.removeprefix(prefix)
        for k, v in settings.every(conn, prefix).items()
        if (v.strip() if isinstance(v, str) else v)
    ]
