"""Curriculum activities from a spreadsheet (ADR 0220), by a coordinator, as the objectives upload is (`bulk_curriculum`).

A row with no code is a new activity of its grade, `ACT-<grade>-U###`: its history names the coordinator who uploaded it,
so a reload leaves it as it is (`seed_activity.by_a_person`). An activity of that grade with the same name waits for
"Load anyway". A row that names a code fills only the empty fields of the activity already there (steps, materials, the
four rubric levels), one history row each; a field that holds something else is left and the row says so.

`objectives` ties the activity to one to three objectives, by code, separated by `;`. A tie the activity already has is
kept as it is; a new one is a person's and joins at the end of the activity's own order, as on the activity's page."""

import re
from typing import Any

from engine.core import bulk, db
from engine.w1_bank import bulk_curriculum as shared_rules

FILLED = ("steps", "materials", "level_0", "level_1", "level_2", "level_3")
MOST_TIES = 3


def _ties(conn: db.Conn, tenant: db.Id, typed: str) -> list[str]:
    """`LO-G3-0012; LO-G3-0013` → the codes as the curriculum spells them; refuses one that is not an objective."""
    asked = [c.strip() for c in re.split(r"[;,\n]", typed) if c.strip()]
    if len(asked) > MOST_TIES:
        raise ValueError(
            f"An activity is tied to at most {MOST_TIES} objectives: this row names {len(asked)}."
        )
    found = []
    for c in asked:
        got = conn.execute(
            "select code from learning_objective where tenant_id = %s and upper(code) = upper(%s)",
            (tenant, c),
        ).fetchone()
        if got is None:
            raise ValueError(f"{c} is not an objective in the curriculum.")
        found.append(got["code"])
    return list(dict.fromkeys(found))


def _tie(conn: db.Conn, tenant: db.Id, code: str, los: list[str]) -> int:
    """The ties the activity lacks, each a person's at the end of its order → how many were added."""
    added = 0
    for lo in los:
        done = conn.execute(
            "insert into activity_objective (tenant_id, activity_code, lo_code, source, ord) values (%s, %s, %s, 'person',"
            " (select coalesce(max(ord), 0) + 1 from activity_objective where tenant_id = %s and activity_code = %s))"
            " on conflict do nothing",
            (tenant, code, lo, tenant, code),
        ).rowcount
        added += done
    return added


def _tied(n: int) -> str:
    return f"tied to {n} objective{'' if n == 1 else 's'}" if n else ""


def _top_up(
    conn: db.Conn, shared: dict[str, Any], cells: dict[str, str], band: str, los: list[str]
) -> dict[str, Any]:
    tenant = shared["tenant"]
    have = conn.execute(
        "select code, band, name, "
        + ", ".join(FILLED)
        + " from activity where tenant_id = %s and upper(code) = upper(%s)"
        " for update",
        (tenant, cells["code"]),
    ).fetchone()
    if have is None:
        raise ValueError(f"There is no activity {cells['code']}: leave code empty to add a new one.")
    listed = conn.execute(
        "select 1 from activity_material where tenant_id = %s and activity_code = %s limit 1",
        (tenant, have["code"]),
    ).fetchone()
    said = [f"grade left as {have['band']}" if have["band"] != band else ""]
    said.append(shared_rules.fill(conn, tenant, "activity", have, "name", cells["name"]))
    for f in FILLED:
        if f == "materials" and listed and cells[f]:
            said.append("materials left as their list")
            continue
        said.append(shared_rules.fill(conn, tenant, "activity", have, f, cells[f]))
        if f == "steps" and said[-1] == "steps filled":
            conn.execute(
                "update activity set steps_list = null where tenant_id = %s and code = %s",
                (tenant, have["code"]),
            )
    said.append(_tied(_tie(conn, tenant, have["code"], los)))
    what = [s for s in said if s] or ["nothing new"]
    return {"goes": ", ".join([f"{have['name']} ({have['code']})", *what]), "added": False}


def _activity(conn: db.Conn, shared: dict[str, Any], row: bulk.Row) -> dict[str, Any]:
    cells = row["cells"]
    band = shared_rules.grade(shared, cells["grade"])
    sub, word = shared_rules.subject(conn, shared, cells["subject"])
    shared_rules.words(cells["name"], cells["strand"], *(cells[f] for f in FILLED))
    los = _ties(conn, shared["tenant"], cells["objectives"]) if cells["objectives"] else []
    if cells["code"]:
        return _top_up(conn, shared, cells, band, los)
    twin = conn.execute(
        "select code from activity where tenant_id = %s and band = %s and lower(name) = lower(%s) limit 1",
        (shared["tenant"], band, cells["name"]),
    ).fetchone()
    if twin and not row["choice"].get("anyway"):
        raise bulk.Pending(
            "already", f"{band} already has an activity called {cells['name']} ({twin['code']})."
        )
    code = shared_rules.next_code(conn, shared["tenant"], "activity", f"ACT-{band}-U")
    conn.execute(
        "insert into activity (tenant_id, code, band, strand, name, subject_code, source_file, "
        + ", ".join(FILLED)
        + ")"
        " values (%s, %s, %s, %s, %s, %s, 'upload'" + ", %s" * len(FILLED) + ")",
        (shared["tenant"], code, band, cells["strand"], cells["name"], sub, *(cells[f] for f in FILLED)),
    )
    _tie(conn, shared["tenant"], code, los)
    tied = _tied(len(los))
    return {"goes": f"Adds {code} to {band} {word}, {cells['strand']}: {cells['name']}" + (f", {tied}" if tied else ""),
            "added": True}  # fmt: skip


ACTIVITIES = bulk.Kind(
    name="activities",
    columns=("grade", "subject", "strand", "name", "code", "objectives", *FILLED),
    required=("grade", "subject", "strand", "name"),
    start=shared_rules.start,
    one=_activity,
)
