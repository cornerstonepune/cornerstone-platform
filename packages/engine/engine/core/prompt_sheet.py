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
subject has no active sheet for the purpose yet; a subject no core pins (a second subject, #1398) gets its lowest seeded
version live the same way, so a new subject is rows only. After that only the engine moves `active` (ticket 06, by eval). So the
pin and the active row agree on every seeded database (tests/test_prompt_sheet.py holds them together), and whoever moves
`active` past the pin moves the pin in the same change, or the shared rows and the subject's sheet say different things.

The load never fails as a whole because of a sheet (it runs on every deploy): a sheet whose subject is not a row of the
school, or whose seeded words differ from the version stored, is skipped and said (a warning, and the returned list).
The table itself comes from migration 20270401090000, which must run before the code that loads it is deployed.
"""

import functools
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
    "core_version",
    "cores",
    "for_run",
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


@functools.cache
def _core_versions() -> dict[str, tuple[str, int]]:
    """{purpose: (core, the prompt version that core is)}, read once a process: a run asks for it at every call."""
    out = {
        p["purpose"]: (core, int(p["version"])) for p, core, _ in skill_spec.cores(settings.SEED / "skills")
    }
    for p in settings.seed("prompts.json", "prompts"):
        if p.get("sheet"):
            out[p["purpose"]] = ((settings.SEED / p["text_file"]).read_text(), int(p["version"]))
    return out


def core_version(purpose: str) -> int | None:
    """The prompt version whose words are `purpose`'s core with a sheet; None for a purpose that is one row."""
    got = _core_versions().get(purpose)
    return got[1] if got else None


def for_run(
    conn: db.Conn, row: dict[str, Any], purpose: str, subject: str, version: int | None = None
) -> dict[str, Any]:
    """The prompt row a run for `subject` asks with (ticket 06, #1395): `row` (the shared row `llm.active_prompt`
    found) with its words made of the core and the subject's active sheet, or sheet `version` (a draft tried or scored),
    and `sheet` naming that version. Its model, schema, effort and id stay the row's. As it is:
      * a row of the subject's own (ADR 0009), or a purpose that is one row, or an older version than the core's (an
        eval of that version): its words are not a core's;
      * a subject with no sheet for the purpose: the shared words, as every run asked before the sheets.
    A sheet version named that is not there is refused (SheetError), never guessed. Maths' active sheet composes the
    shared row's bytes (tests/test_prompt_sheet_runtime.py)."""
    got = _core_versions().get(purpose)
    if row.get("subject") is not None or got is None or got[1] != row["version"]:
        if version is not None:
            raise SheetError(
                f"{purpose!r} v{row['version']} is not a core with a sheet: no sheet {version} to ask with"
            )
        return row
    found = conn.execute(
        "select version, text from prompt_sheet where tenant_id = %s and purpose = %s and subject = %s"
        " and (active and %s::int is null or version = %s::int)",
        (row["tenant_id"], sheet_purpose(purpose), subject, version, version),
    ).fetchone()
    if found is None:
        if version is not None:
            raise SheetError(
                f"no sheet version {version} for {sheet_purpose(purpose)!r} (subject {subject!r})"
            )
        return row
    return {**row, "text": compose(got[0], found["text"]), "sheet": found["version"]}


def core(purpose: str) -> str:
    """The locked core of `purpose`, with its one slot."""
    got = cores().get(purpose)
    if got is None:
        raise SheetError(f"{purpose!r} has no core and sheet: its prompt is one row")
    return got[0]


def load(conn: db.Conn, t: db.Id) -> list[str]:
    """The seeded sheets as rows; → what was skipped, each said as a warning too. A version is written once: a second
    load adds only versions not there. The version a core pins is the subject's active sheet when the subject has none
    active yet; for a subject no core pins (#1398), its lowest seeded version is. Maths' sheets are all pinned: unchanged."""
    pins = {(sheet_purpose(p), pin.subject, pin.version) for p, (_, pin) in cores().items()}
    pinned_subjects = {subject for _, subject, _ in pins}
    first: dict[tuple[str, str], int] = {}
    for s in seeded():
        k = (s["purpose"], s["subject"])
        first[k] = min(first.get(k, s["version"]), s["version"])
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
        none_live = (
            " not exists (select 1 from prompt_sheet where tenant_id = %(t)s and purpose = %(purpose)s"
            " and subject = %(subject)s and active)"
        )
        new_subject_first = (
            s["subject"] not in pinned_subjects and s["version"] == first[(s["purpose"], s["subject"])]
        )
        if row:
            if row["text"] != s["text"]:
                skipped.append(
                    f"{name} skipped: its file differs from the version stored (a change is a new version)"
                )
            elif new_subject_first:  # a draft from a load before #1398, nothing of the subject live since
                conn.execute(
                    "update prompt_sheet set active = true where tenant_id = %(t)s and purpose = %(purpose)s"
                    " and subject = %(subject)s and version = %(version)s and" + none_live,
                    {"t": t, **s},
                )
            continue
        conn.execute(
            "insert into prompt_sheet (tenant_id, purpose, subject, version, text, active)"
            " select %(t)s, %(purpose)s, %(subject)s, %(version)s, %(text)s, %(live)s and" + none_live,
            {"t": t, **s, "live": key in pins or new_subject_first},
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
    """The prompt `purpose` composes for `subject`: the locked core with the subject's sheet. A run asks with the same
    words through `for_run` (`llm.generate(..., subject=)`)."""
    return compose(core(purpose), sheet(conn, t, purpose, subject, version)["text"])
