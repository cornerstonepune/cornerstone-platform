"""The chain's one source loader (ADRs 0128, 0129): a published list or the school's syllabus goes into
`framework_statement` exactly as written, with its place, and nothing else ever writes a source.

from_grid  a tab's cells (a CSV download or the Sheets API's values) -> the one format, by a seeded layout, no judgement
load       the one format -> rows; a second load changes nothing; a line the source no longer holds is reported, never
           deleted or changed. Rows are upserted by `frameworks.STATEMENT`, the statement loader that already exists.
The format is supabase/seed/sources/README.md.
"""

import hashlib
import re
from dataclasses import dataclass, field
from typing import Any

from engine.core import db, frameworks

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
    return f"{level}.{subject}." + hashlib.sha256(" | ".join([*chain, text]).encode()).hexdigest()[:10]


def from_grid(grid: list[list[str]], layout: dict[str, Any], level: str) -> Source:
    """A tab's cells, row by row, into the one format. `layout` (seeded, supabase/seed/sources/README.md) names the tab,
    the column of the subject heading, the unit number, the unit and the lines, the bullet mark, and the term pattern.
    A subject heading row starts that subject; a term row a `strand`; a unit row a `substrand` (printed_code = its
    number) and one `learning_objective` per bullet, in order, words exactly as written (outer spaces and the bullet
    mark removed, nothing else). The framework is the layout's. A row no rule matches (a title, the header row, an
    empty row) is never dropped silently: the result's "skipped" lists it as [its row number, its cells]."""
    col, term = layout["columns"], re.compile(layout["term"])
    rows: list[dict[str, Any]] = []
    skipped: list[Any] = []
    subject, strand, unit = None, None, None
    ords: dict[Any, int] = {}

    def add(kind: str, text: str, parent: int | None, **more: Any) -> int:
        ords[(kind, parent)] = ords.get((kind, parent), 0) + 1
        rows.append({"subject": subject, "kind": kind, "text": text, "ord": ords[(kind, parent)], **more}
                    | ({} if parent is None else {"parent": parent}))  # fmt: skip
        return len(rows) - 1

    for n, cells in enumerate(grid, 1):
        at = lambda i: cells[i].strip() if i < len(cells) else ""  # noqa: E731
        head = at(col["heading"])
        if sum(bool(c.strip()) for c in cells) == 1 and not term.match(head):  # a subject heading, or a title
            subject, strand = layout["subjects"].get(head), None
            if subject is None:
                skipped.append([n, cells])
        elif subject and term.match(head) and not at(col["unit"]):
            strand = add("strand", head, None, note=layout["tab"].format(grade=level))
        elif subject and at(col["unit_no"]).isdigit() and at(col["unit"]):
            unit = add("substrand", at(col["unit"]), strand, printed_code=at(col["unit_no"]))
            for line in at(col["lines"]).split("\n"):
                if line.strip():
                    add("learning_objective", line.strip().removeprefix(layout["bullet"]).strip(), unit)
        else:
            skipped.append([n, cells])
    return {"framework": layout["framework"], "level": level, "rows": rows, "skipped": skipped}


def load(conn: db.Conn, t: db.Id, source: Source) -> Report:
    """Puts the framework and every row in; reports what it added, moved and found vanished."""
    f, level, report = source["framework"], source["level"], Report()
    conn.execute(
        "insert into framework (tenant_id, code, name, publisher, kind, edition) values (%s,%s,%s,%s,%s,%s)"
        " on conflict (tenant_id, code) do update set name = excluded.name, publisher = excluded.publisher,"
        " kind = excluded.kind, edition = excluded.edition, updated_at = now()"
        " where (framework.name, framework.publisher, framework.kind, framework.edition)"
        " is distinct from (excluded.name, excluded.publisher, excluded.kind, excluded.edition)",
        (t, f["code"], f["name"], f["publisher"], f["kind"], f.get("edition")),
    )
    codes: list[str] = []
    chains: list[list[str]] = []  # each row's parents' texts, by the row's index
    for r in source["rows"]:
        p = r.get("parent")
        parent = codes[p] if isinstance(p, int) else p
        chain = chains[p] + [source["rows"][p]["text"]] if isinstance(p, int) else ([p] if p else [])
        code = r.get("code") or code_of(level, r["subject"], chain, r["text"])
        codes.append(code)
        chains.append(chain)
        row = {**frameworks.BLANK, "framework_code": f["code"], "code": code, "printed_code": r.get("printed_code"),
               "parent_code": parent, "kind": r["kind"], "level_code": level, "area": r["subject"], "text": r["text"],
               "text_sha256": hashlib.sha256(r["text"].encode()).hexdigest(), "items": "[]", "ord": r.get("ord"),
               "note": r.get("note"), "t": t}  # fmt: skip
        was = conn.execute(
            "select text, ord, parent_code, note, printed_code from framework_statement"
            " where tenant_id = %s and framework_code = %s and code = %s",
            (t, f["code"], code),
        ).fetchone()
        if not was:
            report.added.append(code)
        elif (was["text"], was["ord"], was["parent_code"], was["note"], was["printed_code"]) != (
            r["text"], r.get("ord"), parent, r.get("note"), r.get("printed_code"),
        ):  # fmt: skip
            report.changed.append(code)
        else:
            report.unchanged += 1
        conn.execute(frameworks.STATEMENT, row)
    for r in conn.execute(
        "select code from framework_statement where tenant_id = %s and framework_code = %s and level_code = %s"
        " and area = any(%s) order by code",
        (t, f["code"], level, sorted({r["subject"] for r in source["rows"]})),
    ):
        if r["code"] not in codes:
            report.vanished.append(r["code"])
    return report
