"""An AI step's prompt is a locked core plus a subject sheet (Curriculum Studio, #1394; SPEC "Prompt = core + subject sheet";
ADR 0195).

    core    git, changed only by ADR: the skill's frame and its SKILL.md, or a prompt file, with one `{{sheet}}` slot
    sheet   the subject's words, rules and examples for that purpose: rows of `prompt_sheet`, one per subject, purpose and
            version, a version's words never rewritten. Seeded from `supabase/seed/sheets/<SUBJECT>/<purpose>.v<N>.txt`.

A core pins the sheet its shared prompt rows are made from (SKILL.md front matter `sheet:`, a prompts.json entry's
`sheet`; `sheet_text.Pin`); maths' wording before the split is the first maths sheet, so those rows keep their bytes. A
skill's checker (`skill.<name>.validate`) reads its writer's sheet, as it reads its writer's standard. A second subject is
rows only: its sheet composed with the same core gives its prompt, with no code.

One source of truth for which sheet is live. The load makes the pinned version a subject's active sheet only when that
subject has no active sheet for the purpose yet; after that only the engine moves `active` (ticket 06, by eval). So the
pin and the active row agree on every seeded database (tests/test_prompt_sheet.py holds them together), and whoever moves
`active` past the pin moves the pin in the same change, or the shared rows and the subject's sheet say different things.

The load never fails as a whole because of a sheet (it runs on every deploy): a sheet whose subject is not a row of the
school, or whose seeded words differ from the version stored, is skipped and said (a warning, and the returned list).
The table itself comes from migration 20270331090000, which must run before the code that loads it is deployed.
"""

import logging
from typing import Any

from engine.core import db, settings, skill_spec
from engine.core.sheet_text import SLOT, Pin, SheetError, compose, seeded

__all__ = [
    "SLOT",
    "Pin",
    "SheetError",
    "compose",
    "core",
    "cores",
    "load",
    "seeded",
    "sheet",
    "sheet_purpose",
    "text",
]

log = logging.getLogger(__name__)


def sheet_purpose(purpose: str) -> str:
    """The purpose whose sheet `purpose` reads: a skill's checker reads its writer's."""
    return skill_spec.writer_purpose(purpose)


def cores() -> dict[str, tuple[str, Pin]]:
    """{purpose: (core, the sheet its shared rows are made from)} for every purpose split into core and sheet. Keyed by
    purpose: a purpose has one core, its seeded version's (statement_match v1 is one row, not a core)."""
    out = {p["purpose"]: (core, pin) for p, core, pin in skill_spec.cores(settings.SEED / "skills")}
    for p in settings.seed("prompts.json", "prompts"):
        if p.get("sheet"):
            out[p["purpose"]] = ((settings.SEED / p["text_file"]).read_text(), Pin.of(p["sheet"]))
    return out


def core(purpose: str) -> str:
    """The locked core of `purpose`, with its one slot."""
    got = cores().get(purpose)
    if got is None:
        raise SheetError(f"{purpose!r} has no core and sheet: its prompt is one row")
    return got[0]


def load(conn: db.Conn, t: db.Id) -> list[str]:
    """The seeded sheets as rows; → what was skipped, each said as a warning too. A version is written once: a second
    load adds only versions not there. The version a core pins is the subject's active sheet when the subject has none
    active yet."""
    pins = {(sheet_purpose(p), pin.subject, pin.version) for p, (_, pin) in cores().items()}
    subjects = {
        r["code"] for r in conn.execute("select code from subject where tenant_id = %s", (t,)).fetchall()
    }
    skipped: list[str] = []
    for s in seeded():
        key = (s["purpose"], s["subject"], s["version"])
        name = f"sheet {s['subject']}/{s['purpose']}.v{s['version']}"
        if s["subject"] not in subjects:
            skipped.append(f"{name} skipped: the school has no subject {s['subject']!r}")
            continue
        row = conn.execute(
            "select text from prompt_sheet where tenant_id = %s and purpose = %s and subject = %s and version = %s",
            (t, *key),
        ).fetchone()
        if row:
            if row["text"] != s["text"]:
                skipped.append(
                    f"{name} skipped: its file differs from the version stored (a change is a new version)"
                )
            continue
        conn.execute(
            "insert into prompt_sheet (tenant_id, purpose, subject, version, text, active)"
            " select %(t)s, %(purpose)s, %(subject)s, %(version)s, %(text)s, %(pinned)s and not exists"
            " (select 1 from prompt_sheet where tenant_id = %(t)s and purpose = %(purpose)s"
            " and subject = %(subject)s and active)",
            {"t": t, **s, "pinned": key in pins},
        )
    for line in skipped:
        log.warning(line)
    return skipped


def sheet(conn: db.Conn, t: db.Id, purpose: str, subject: str, version: int | None = None) -> dict[str, Any]:
    """The subject's sheet row for `purpose`: its active version, or the version named (a draft is scored by version)."""
    row = conn.execute(
        "select purpose, subject, version, text, active from prompt_sheet where tenant_id = %s and purpose = %s"
        " and subject = %s and (active and %s::int is null or version = %s::int)",
        (t, sheet_purpose(purpose), subject, version, version),
    ).fetchone()
    if row is None:
        what = f"version {version} of" if version else "an active"
        raise SheetError(f"no {what} sheet for {sheet_purpose(purpose)!r} (subject {subject!r})")
    return row


def text(conn: db.Conn, t: db.Id, purpose: str, subject: str, version: int | None = None) -> str:
    """The prompt `purpose` composes for `subject`: the locked core with the subject's sheet. Not yet used at run time:
    every run reads the shared prompt row (ticket 06 decides how a subject's own sheet reaches `llm.generate`)."""
    return compose(core(purpose), sheet(conn, t, purpose, subject, version)["text"])
