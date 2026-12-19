"""Draft a playbook from last year's files (ADR 0260; Nimish, 18 Dec 2026): on Work › Playbooks a coordinator uploads last year's
papers for an event (an instruction first-pager, an evaluation sheet, a schedule, a WhatsApp chat export) and the model proposes a
playbook: its steps with a role, days before the event, instructions, do's and don'ts. Nothing is saved here: the person reads and
edits the draft and saves it through the ordinary doors (`playbook_save`, `playbook_step_save`).

Pure, like `desk/notice_draft.py`: no adapter is imported. The route passes in `model` (the prompt `playbook_draft` through
`adapters.llm`). Files are read to text here from bytes (PDF with pymupdf, Word and Excel from their zip, plain text as it is);
nothing leaves the machine for that. The code checks every draft before anyone sees it (`problems`): at most 40 steps, every role one
of the school's, days before between -60 and 365, every step titled, and no child's name from the school's records.
A draft that fails is refused in words, not shown."""

import re
import zipfile
from collections.abc import Callable
from io import BytesIO
from typing import Any
from xml.etree import ElementTree

from engine.core import db, settings

Model = Callable[[dict[str, str], int | None], dict[str, Any]]  # (variables, version) -> the model's JSON

PURPOSE = "playbook_draft"
MAX_STEPS = 40
DAYS = (-60, 365)
MAX_FILE = 4 * 1024 * 1024
MAX_FILES = 8
MAX_TEXT = 60_000  # characters of last year's files the model reads, shared out between the files
MAX_EVENT = 120
EXTENSIONS = (".txt", ".md", ".csv", ".pdf", ".docx", ".xlsx")


class Refused(Exception):
    """Why no draft is shown, in words for the person, with the HTTP status the route answers."""

    def __init__(self, words: str, status: int = 422):
        super().__init__(words)
        self.status = status


# ---------------------------------------------------------------- reading the files


def _docx_text(body: bytes) -> str:
    with zipfile.ZipFile(BytesIO(body)) as z:
        root = ElementTree.fromstring(z.read("word/document.xml"))
    ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    return "\n".join("".join(t.text or "" for t in p.iter(f"{ns}t")) for p in root.iter(f"{ns}p"))


def _xlsx_text(body: bytes) -> str:
    import openpyxl

    wb = openpyxl.load_workbook(BytesIO(body), read_only=True, data_only=True)
    out = []
    for ws in wb.worksheets:
        out.append(f"[sheet {ws.title}]")
        for row in ws.iter_rows(values_only=True):
            cells = [str(c).strip() for c in row if c is not None and str(c).strip()]
            if cells:
                out.append(" | ".join(cells))
    return "\n".join(out)


def _pdf_text(body: bytes) -> str:
    import pymupdf

    with pymupdf.open(stream=body, filetype="pdf") as d:
        return "\n".join(str(page.get_text()) for page in d)


def file_text(name: str, body: bytes) -> str:
    """One file's words, or Refused in words when it cannot be read."""
    ending = (re.search(r"\.[a-z0-9]+$", name.lower()) or [""])[0]
    if ending not in EXTENSIONS:
        raise Refused(
            f"{name}: choose a PDF, a Word or Excel file, or a text file (a WhatsApp chat export is .txt)."
        )
    if len(body) > MAX_FILE:
        raise Refused(f"{name} is over 4 MB.")
    try:
        if ending == ".pdf":
            text = _pdf_text(body)
        elif ending == ".docx":
            text = _docx_text(body)
        elif ending == ".xlsx":
            text = _xlsx_text(body)
        else:
            text = body.decode("utf-8", errors="replace")
    except Exception:  # a damaged file: every reader has its own errors
        raise Refused(
            f"{name} could not be read. Save it again, or paste its words into a .txt file."
        ) from None
    text = re.sub(r"[ \t]+", " ", text).strip()
    if not text:
        raise Refused(f"{name} has no text in it (a scan of paper cannot be read here).")
    return text


def files_text(files: list[tuple[str, bytes]]) -> str:
    """Every file's words, each under its name, cut to share MAX_TEXT between them."""
    if not files:
        raise Refused("Choose at least one file from last year.")
    if len(files) > MAX_FILES:
        raise Refused(f"Choose at most {MAX_FILES} files.")
    share = MAX_TEXT // len(files)
    parts = []
    for name, body in files:
        text = file_text(name, body)
        cut = " [cut: the rest of this file was not read]" if len(text) > share else ""
        parts.append(f"=== FILE: {name} ===\n{text[:share]}{cut}")
    return "\n\n".join(parts)


# ---------------------------------------------------------------- checking the draft


def _lines(v: Any) -> list[str]:
    return [" ".join(str(x).split()) for x in v if str(x).strip()] if isinstance(v, list) else []


def clean(out: dict[str, Any]) -> dict[str, Any]:
    """The model's JSON in the one shape the page takes; no judgement here."""
    steps = []
    for s in out.get("steps") or []:
        if not isinstance(s, dict):
            continue
        days = s.get("days_before")
        steps.append(
            {
                "title": " ".join(str(s.get("title", "")).split()),
                "role_code": str(s.get("role_code") or "").strip(),
                "days_before": days if isinstance(days, int) and not isinstance(days, bool) else None,
                "instructions": str(s.get("instructions") or "").strip(),
                "dos": _lines(s.get("dos")),
                "donts": _lines(s.get("donts")),
            }
        )
    return {
        "name": " ".join(str(out.get("name", "")).split()),
        "purpose": str(out.get("purpose") or "").strip(),
        "steps": steps,
        "unclear": _lines(out.get("unclear")),
    }


def names_in(text: str, child_names: list[str]) -> list[str]:
    """The children's names (first or last, three letters or more) that stand as words in `text`."""
    low = text.lower()
    found = {
        n for n in child_names if len(n) >= 3 and re.search(rf"(?<!\w){re.escape(n.lower())}(?!\w)", low)
    }
    return sorted(found)


def _step_problems(i: int, s: dict[str, Any], role_codes: list[str]) -> list[str]:
    """Why step `i` cannot stand, in words."""
    out: list[str] = []
    if not s["title"]:
        out.append(f"step {i} has no title")
    if len(s["title"]) > 200 or len(s["instructions"]) > 2000:
        out.append(f"step {i} is too long (a title of 200 and instructions of 2,000 characters at most)")
    if s["role_code"] not in role_codes:
        out.append(f"step {i} names a role the school does not have ({s['role_code'] or 'none'})")
    d = s["days_before"]
    if d is None or not DAYS[0] <= d <= DAYS[1]:
        out.append(f"step {i} has days before out of range ({d}; it must be {DAYS[0]} to {DAYS[1]})")
    return out


def problems(draft: dict[str, Any], role_codes: list[str], child_names: list[str]) -> list[str]:
    """Why a draft cannot be shown, in words; empty when it can."""
    out: list[str] = []
    steps = draft["steps"]
    if not draft["name"]:
        out.append("it has no name")
    if len(draft["name"]) > 120 or len(draft["purpose"]) > 1000:
        out.append("its name or purpose is too long (120 and 1,000 characters at most)")
    if not steps:
        out.append("it has no steps")
    if len(steps) > MAX_STEPS:
        out.append(f"it has {len(steps)} steps, more than {MAX_STEPS}")
    for i, s in enumerate(steps, 1):
        out += _step_problems(i, s, role_codes)
    text = "\n".join(
        [draft["name"], draft["purpose"], *draft["unclear"]]
        + [f"{s['title']}\n{s['instructions']}\n" + "\n".join(s["dos"] + s["donts"]) for s in steps]
    )
    if kids := names_in(text, child_names):
        out.append(f"it names a child ({', '.join(kids)}); a playbook never does")
    return out


def variables(event: str, files: str, roles: list[tuple[str, str]]) -> dict[str, str]:
    """What the model reads: the event's name, the school's roles (code: label) and last year's files."""
    return {
        "event": " ".join(event.split()),
        "roles": "\n".join(f"{c}: {label}" for c, label in roles),
        "files": files,
        "max_steps": str(MAX_STEPS),
    }


def ask_model(
    model: Model,
    vars_: dict[str, str],
    role_codes: list[str],
    child_names: list[str],
    version: int | None = None,
) -> dict[str, Any]:
    """One draft for these files, checked by code: the cleaned draft plus `problems`."""
    got = clean(model(vars_, version))
    return {**got, "problems": problems(got, role_codes, child_names)}


def school_reads(conn: db.Conn, t: db.Id) -> tuple[list[tuple[str, str]], list[str]]:
    """The school's roles (code, label) and the names of its children (first and last, as words)."""
    roles = [
        (r["code"], r["label"])
        for r in conn.execute(
            "select code, label from role where tenant_id = %s order by ord", (t,)
        ).fetchall()
    ]
    # through the pii door, which logs the read: the engine's role reads no pii table
    names = [r["w"] for r in conn.execute("select w from pii.child_name_words(%s) w", (t,)).fetchall()]
    return roles, sorted(names)


def draft(
    conn: db.Conn, t: db.Id, model: Model, event: str, files: list[tuple[str, bytes]]
) -> dict[str, Any]:
    """The files of last year answered with a draft playbook, or Refused. `model` raises its own errors (no active prompt, no
    credit): the route says them."""
    event = event.strip()
    if not event:
        raise Refused("Say which event this playbook is for.")
    if len(event) > MAX_EVENT:
        raise Refused(f"Keep the event's name under {MAX_EVENT} characters.")
    text = files_text(files)
    roles, child_names = school_reads(conn, t)
    if kids := names_in(text, child_names):
        # children's names never go to the AI (CLAUDE.md: names live only in pii); the person takes them out first
        raise Refused(
            f"These files name {len(kids)} {'child' if len(kids) == 1 else 'children'}. "
            "Take children's names out of the files (or leave out the sheets that list them), then try again."
        )
    got = ask_model(model, variables(event, text, roles), [c for c, _ in roles], child_names)
    if got["problems"]:
        raise Refused(
            "The AI's draft could not be used ("
            + "; ".join(got["problems"])
            + "). Try again, or with fewer files."
        )
    return {k: got[k] for k in ("name", "purpose", "steps", "unclear")}


def evaluate(model: Model, version: int | None = None) -> dict[str, Any]:
    """The fixed cases in supabase/seed/playbook_draft_gold.json, each answered once: a case passes when its draft passes every
    check by code and its words carry every word the case says it must (`must`, case aside)."""
    cases = settings.seed("playbook_draft_gold.json", "cases")
    roles = [(r["code"], r["label"]) for r in settings.seed("playbook_draft_gold.json", "roles")]
    kids = settings.seed("playbook_draft_gold.json", "children")
    rows = []
    for c in cases:
        files = "\n\n".join(f"=== FILE: {f['name']} ===\n{f['text']}" for f in c["files"])
        got = ask_model(model, variables(c["event"], files, roles), [r for r, _ in roles], kids, version)
        text = "\n".join(
            [got["name"], got["purpose"]]
            + [f"{s['title']} {s['instructions']} {' '.join(s['dos'] + s['donts'])}" for s in got["steps"]]
        ).lower()
        missing = [m for m in c.get("must", []) if m.lower() not in text]
        rows.append(
            {
                "case": c["id"],
                "title": f"{got['name']} ({len(got['steps'])} steps)",
                "problems": got["problems"] + ([f"missing {missing}"] if missing else []),
            }
        )
    passed = sum(1 for r in rows if not r["problems"])
    return {"n": len(rows), "passed": passed, "rows": rows}
