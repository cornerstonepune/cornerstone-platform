"""An AI step's prompt is a locked core plus a subject sheet (Curriculum Studio, #1394; SPEC "Prompt = core + subject sheet").

    core    git, changed only by ADR: the skill's frame and its SKILL.md, or a prompt file, with one `{{sheet}}` slot
    sheet   the subject's words, rules and examples for that purpose: rows of `prompt_sheet`, one per subject, purpose and
            version, a version's words never rewritten. Seeded from `supabase/seed/sheets/<SUBJECT>/<purpose>.v<N>.txt`.

A core names the sheet its shared prompt rows are made from (SKILL.md front matter `sheet:`, a prompts.json entry's
`sheet`); maths' wording before the split is the first maths sheet, so those rows keep their bytes. A skill's checker
(`skill.<name>.validate`) reads its writer's sheet, as it reads its writer's standard. A second subject is rows only:
its sheet composed with the same core gives its prompt, with no code.
"""

import re
from pathlib import Path
from typing import Any

from engine.core import db

SLOT = "{{sheet}}"
SHEETS = db.REPO_ROOT / "supabase" / "seed" / "sheets"
_FILE = re.compile(r"\A(?P<purpose>.+)\.v(?P<version>\d+)\.txt\Z")


class SheetError(Exception):
    """A core without its one slot, a sheet that holds a slot, or a sheet that is not there."""


def compose(core: str, sheet: str) -> str:
    """The prompt: the core with its one slot filled by the sheet."""
    if core.count(SLOT) != 1:
        raise SheetError(f"a core holds exactly one {SLOT} (this one holds {core.count(SLOT)})")
    if SLOT in sheet:
        raise SheetError(f"a sheet never holds {SLOT}")
    return core.replace(SLOT, sheet)


def sheet_purpose(purpose: str) -> str:
    """The purpose whose sheet `purpose` reads: a skill's checker reads its writer's."""
    return purpose.removesuffix(".validate") if purpose.startswith("skill.") else purpose


def seeded(root: Path = SHEETS) -> list[dict[str, Any]]:
    """Every seeded sheet: {purpose, subject, version, text}. The file's last newline is the file's, not the sheet's."""
    out: list[dict[str, Any]] = []
    for f in sorted(root.glob("*/*.txt")) if root.exists() else []:
        m = _FILE.match(f.name)
        if not m:
            raise SheetError(f"{f.relative_to(root)} is not <SUBJECT>/<purpose>.v<N>.txt")
        out.append(
            {
                "purpose": m["purpose"],
                "subject": f.parent.name,
                "version": int(m["version"]),
                "text": f.read_text().removesuffix("\n"),
            }
        )
    return out


def seeded_text(pin: dict[str, Any], purpose: str, root: Path = SHEETS) -> str:
    """The seeded sheet a core pins ({subject, version}) for `purpose`."""
    for s in seeded(root):
        if (s["purpose"], s["subject"], s["version"]) == (
            sheet_purpose(purpose),
            pin["subject"],
            pin["version"],
        ):
            return s["text"]
    raise SheetError(f"no seeded sheet {pin['subject']}/{sheet_purpose(purpose)}.v{pin['version']}")


def cores() -> dict[str, tuple[str, dict[str, Any]]]:
    """{purpose: (core, the sheet its shared rows are made from)} for every purpose split into core and sheet."""
    from engine.core import settings, skill_spec  # both read seed files through this module

    out = {p["purpose"]: (core, pin) for p, core, pin in skill_spec.cores(settings.SEED / "skills")}
    for p in settings.seed("prompts.json", "prompts"):
        if p.get("sheet"):
            out[p["purpose"]] = ((settings.SEED / p["text_file"]).read_text(), p["sheet"])
    return out


def core(purpose: str) -> str:
    """The locked core of `purpose`, with its one slot."""
    got = cores().get(purpose)
    if got is None:
        raise SheetError(f"{purpose!r} has no core and sheet: its prompt is one row")
    return got[0]


def load(conn: db.Conn, t: db.Id) -> None:
    """The seeded sheets as rows. A version is written once: a second load adds only versions not there, and a seeded
    version whose words differ from its row is refused (a sheet's words change by a new version). The version a core
    pins is the subject's active sheet when the subject has none active yet; the engine alone changes it after."""
    pins = {(sheet_purpose(p), pin["subject"], pin["version"]) for p, (_, pin) in cores().items()}
    for s in seeded():
        key = (s["purpose"], s["subject"], s["version"])
        row = conn.execute(
            "select text from prompt_sheet where tenant_id = %s and purpose = %s and subject = %s and version = %s",
            (t, *key),
        ).fetchone()
        if row:
            if row["text"] != s["text"]:
                raise SheetError(
                    f"sheet {s['subject']}/{s['purpose']}.v{s['version']} differs from its row: add a version"
                )
            continue
        conn.execute(
            "insert into prompt_sheet (tenant_id, purpose, subject, version, text, active)"
            " select %(t)s, %(purpose)s, %(subject)s, %(version)s, %(text)s, %(pinned)s and not exists"
            " (select 1 from prompt_sheet where tenant_id = %(t)s and purpose = %(purpose)s"
            " and subject = %(subject)s and active)",
            {"t": t, **s, "pinned": key in pins},
        )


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
    """The prompt `purpose` composes for `subject`: the locked core with the subject's sheet."""
    return compose(core(purpose), sheet(conn, t, purpose, subject, version)["text"])
