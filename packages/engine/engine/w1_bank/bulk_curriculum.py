"""Curriculum objectives from a spreadsheet (ADR 0220), and what the activities upload (`bulk_activities`) shares with it.
Only a coordinator uploads, as only a coordinator edits the curriculum (`educator_gate.sees_all`, CP-70). A row names its
grade and subject as the school writes them (G3, English or ENG).

A row with no code is a new objective: it gets the next upload code of its grade, `LO-<grade>-U###`, a run of numbers no
loader and no other writer uses, so a reload never meets it; it is a person's (`source = 'person'`), so a reload never
changes it. An objective already of that grade and subject with the same title waits for "Load anyway". A row that names
a code is an objective already there: only its empty fields are filled; a field that holds something else is left as it
is (it is changed on the objective's own page, where the change can be read and undone) and the row says so."""

import re
from typing import Any

from psycopg import sql

from engine.core import bulk, db, school_words
from engine.core import history as kept
from engine.w2_print import educator_gate as gate

TABLES = {"learning_objective": "learning_objective", "activity": "activity"}
SIGNALS = ("Foundational", "Conceptual", "Procedural", "Application", "Stretch")


def start(conn: db.Conn, staff_id: str, rows: list[bulk.Row]) -> dict[str, Any]:
    """Refuses anyone but a coordinator; every change the upload makes is kept as theirs."""
    if not gate.sees_all(conn, staff_id):
        raise PermissionError("Only a coordinator uploads curriculum.")
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    kept.by(conn, f"curriculum_upload staff:{staff_id}", "")
    grades = {
        said.casefold(): r["code"]
        for r in conn.execute("select code, name from grade where tenant_id = %s order by ord", (tenant,))
        for said in (r["code"], r["name"])
    }
    subjects = conn.execute(
        "select code, coalesce(label, name) as word, name from subject where tenant_id = %s order by code",
        (tenant,),
    ).fetchall()
    return {"staff": staff_id, "tenant": tenant, "grades": grades, "subjects": subjects}


def grade(shared: dict[str, Any], typed: str) -> str:
    """A grade by its code or its name in the grade table, in any case."""
    said = shared["grades"].get(typed.strip().casefold())
    if said is None:
        codes = list(dict.fromkeys(shared["grades"].values()))
        raise ValueError(
            f"{typed} is not a grade of the school: write its code ({', '.join(codes[:4])} and so on) or its name."
        )
    return said


def subject(conn: db.Conn, shared: dict[str, Any], typed: str) -> tuple[str, str]:
    """English, ENG or one of the school's other spellings of a subject → (its code, its word)."""
    said = typed.strip().casefold()
    for s in shared["subjects"]:
        if said in (s["code"].casefold(), (s["word"] or "").casefold(), (s["name"] or "").casefold()):
            return s["code"], s["word"]
    from engine.core import subject_map

    got = subject_map.resolve_code(conn, shared["tenant"], typed.strip().upper())
    if got and got[0]:
        return next((s["code"], s["word"]) for s in shared["subjects"] if s["code"] == got[0])
    codes = ", ".join(s["code"] for s in shared["subjects"][:6])
    raise ValueError(f"{typed} is not a subject of the school: use its code ({codes} and so on) or its name.")


def words(*texts: str) -> None:
    """The school's rule on words: a sum is never said to carry or borrow."""
    if bad := sorted({w for t in texts for w in school_words.found(t)}):
        raise ValueError(
            f"Uses {', '.join(bad)}, a word the school does not use in the curriculum: reword it."
        )


def next_code(conn: db.Conn, tenant: db.Id, table: str, prefix: str) -> str:
    """The next upload code: `prefix` and three digits, past every one used (a row above in the same file included)."""
    row = conn.execute(
        sql.SQL("select max((regexp_match(code, %s))[1]::int) as n from {} where tenant_id = %s").format(
            sql.Identifier(TABLES[table])
        ),
        (f"^{re.escape(prefix)}([0-9]+)$", tenant),
    ).fetchone()
    return f"{prefix}{((row or {}).get('n') or 0) + 1:03d}"


def fill(conn: db.Conn, tenant: db.Id, table: str, have: dict[str, Any], field: str, new: str) -> str:
    """One field of a row already there: filled when empty (→ "filled"), else left (→ "left as it is"), or "" when the
    same. Each fill is one UPDATE, so it is one history row."""
    old = (have[field] or "").strip()
    if not new or old.casefold() == new.casefold():
        return ""
    if old:
        return f"{field.replace('_', ' ')} left as it is"
    conn.execute(
        sql.SQL("update {} set {} = %s where tenant_id = %s and code = %s").format(
            sql.Identifier(TABLES[table]), sql.Identifier(field)
        ),
        (new, tenant, have["code"]),
    )
    return f"{field.replace('_', ' ')} filled"


def _signal(typed: str) -> str:
    if not typed:
        return "Foundational"
    found = next((s for s in SIGNALS if s.casefold() == typed.strip().casefold()), None)
    if found is None:
        raise ValueError(f"signal is one of {', '.join(SIGNALS)}, not {typed}.")
    return found


def _existing(conn: db.Conn, shared: dict[str, Any], code: str) -> dict[str, Any]:
    have = conn.execute(
        "select code, band, subject_code, unit, title from learning_objective where tenant_id = %s and upper(code) = upper(%s)"
        " for update",
        (shared["tenant"], code),
    ).fetchone()
    if have is None:
        raise ValueError(f"There is no objective {code}: leave code empty to add a new one.")
    return have


def _top_up(
    conn: db.Conn, shared: dict[str, Any], cells: dict[str, str], band: str, sub: str
) -> dict[str, Any]:
    have = _existing(conn, shared, cells["code"])
    said = []
    if have["band"] != band:
        said.append(f"grade left as {have['band']}")
    if have["subject_code"] is None:
        word = next(s["word"] for s in shared["subjects"] if s["code"] == sub)
        conn.execute(
            "update learning_objective set subject_code = %s, subject = %s where tenant_id = %s and code = %s",
            (sub, word, shared["tenant"], have["code"]),
        )
        said.append("subject filled")
    elif have["subject_code"] != sub:
        said.append(f"subject left as {have['subject_code']}")
    said += [fill(conn, shared["tenant"], "learning_objective", have, f, cells[f]) for f in ("unit", "title")]
    what = [s for s in said if s] or ["nothing new"]
    return {"goes": ", ".join([f"{have['title']} ({have['code']})", *what]), "added": False}


def _objective(conn: db.Conn, shared: dict[str, Any], row: bulk.Row) -> dict[str, Any]:
    cells = row["cells"]
    band = grade(shared, cells["grade"])
    sub, word = subject(conn, shared, cells["subject"])
    signal = _signal(cells["signal"])
    words(cells["title"], cells["unit"])
    if cells["code"]:
        return _top_up(conn, shared, cells, band, sub)
    twin = conn.execute(
        "select code from learning_objective where tenant_id = %s and band = %s and subject_code = %s"
        " and lower(title) = lower(%s) and not retired limit 1",
        (shared["tenant"], band, sub, cells["title"]),
    ).fetchone()
    if twin and not row["choice"].get("anyway"):
        raise bulk.Pending("already", f"{band} {word} already has this objective ({twin['code']}).")
    code = next_code(conn, shared["tenant"], "learning_objective", f"LO-{band}-U")
    conn.execute(
        "insert into learning_objective (tenant_id, code, band, subject, unit, title, signal, source, subject_code, kind)"
        " values (%s, %s, %s, %s, %s, %s, %s, 'person', %s, 'academic')",
        (shared["tenant"], code, band, word, cells["unit"], cells["title"], signal, sub),
    )
    kept.keep(conn, shared["tenant"], ("learning_objective", code, "insert"), None,
              {"title": cells["title"], "band": band, "subject_code": sub, "unit": cells["unit"]},
              f"curriculum_upload staff:{shared['staff']}", staff=shared["staff"])  # fmt: skip
    return {
        "goes": f"Adds {code} to {band} {word}, {cells['unit']}: {cells['title']} ({signal})",
        "added": True,
    }


OBJECTIVES = bulk.Kind(
    name="objectives",
    columns=("grade", "subject", "unit", "title", "code", "signal"),
    required=("grade", "subject", "unit", "title"),
    start=start,
    one=_objective,
)
