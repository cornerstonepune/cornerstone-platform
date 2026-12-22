"""The three coordinators' own seats on the demo site (ADR 0289): each a coordinator's sign-in, an educator's sign-in with a class of her own
and a family whose parent page she can open; a list of things to try, kept as an event so everyone sees how far each has got; and filled-in
sample papers, printed for the class's own children, to upload and mark.

`seed_story.py` calls `seats()` last. The repository is public: who sits where is never written here."""

import datetime as dt
import os
import random
import tempfile
from pathlib import Path
from typing import TYPE_CHECKING, Any

import cv2
import numpy as np
import pymupdf
from psycopg.types.json import Jsonb

from engine.assess import geometry
from engine.core import settings
from engine.core.staff import NODE_DEFAULT_N, add, give_role, staff_hash
from engine.w2_print import handout
from engine.w3_read import boxes, render_pdf

if TYPE_CHECKING:
    from seed_story import Story

R = random.Random(21)
# (grade, the coordinator's sign-in and name, the class's educator, the family whose parent she may be)
SEATS = [
    ("G1", "coordinator1", "Coordinator One", "asha.educator", "Limaye", "Sonal", "Tara"),
    ("G2", "coordinator2", "Coordinator Two", "bina.educator", "Sathaye", "Rhea", "Meher"),
    ("G3", "coordinator3", "Coordinator Three", "chitra.educator", "Phadke", "Manasi", "Ishaan"),
]
FOUNDER = "demo.founder"

# (title, how). {grade} {child} {last} {parent} are the seat's own. Every step names a page as the menu does.
UPLOAD = "Upload the sample papers"
AS_EDUCATOR = [
    ("Teach today's maths lesson", "Open My day and press the maths lesson. Read the steps, what to lay out and what to watch for. Then say how it went: well, mixed or not well, typed or spoken."),
    ("Write what you saw a child do", "On My day press Note about a child. Choose a child, an area and what you saw. Then open Children, the child, and find your note there."),
    (UPLOAD, "Open the document on this page and save the file. Then Assessments, Upload papers, and drop it in. Each page finds its own child."),
    ("Check the answers and see the class report", "Open Assessments and the paper you uploaded. Check the answers the reader was not sure of, then open the class report."),
    ("Read one note to parents and sign it", "Open Assessments, then notes to parents. Read one, change a word if you want, and sign it. Nothing goes to a parent until you sign."),
    ("Ask for a day's leave", "Open your name at the top right, then Leave. Ask for any day next week. You will answer it yourself as the coordinator."),
]  # fmt: skip
AS_COORDINATOR = [
    ("Look at the whole school's day", "Open My day. See every class's lessons, what is late and who is waiting for you."),
    ("Move a lesson in the timetable", "Open Timetable, choose {grade} and change one period. Look at My day as the educator to see it move."),
    ("See what the store is short of", "Open your name at the top right, then Stock. Find what is below its minimum and add what came in."),
    ("Open one child's whole picture", "Open Children, {grade}, then {child} {last}. Look at Learning for her maths, and Notes for what adults have noticed."),
    ("Be a parent, then answer as the school", "Open Families, {last}, and press Copy sign-in link beside {parent}. Open that link on your phone or in a private window and send the school a message. Then come back to Messages here and answer it."),
    ("Run an event", "Open Events, Sports Day. Give someone a new task, write in its chat and turn a message into a task."),
    ("Tell us one thing to change", "Press Report a problem at the top of any page. Say what is wrong or what you would like, and add a screenshot."),
]  # fmt: skip


def seats(s: "Story") -> None:
    password = os.environ["STAGING_PASSWORD"]
    n = int(settings.threshold(s.c, "password.scrypt_n", NODE_DEFAULT_N))
    for _, sign_in, name, *_ in SEATS:
        email = f"{sign_in}@example.test"
        add(s.c, email, name, "coordinator", staff_hash(password, os.urandom(16).hex(), n), [], "Gurukul")
        give_role(s.c, email, "coordinator", f"{FOUNDER}@example.test")
        s.who[sign_in] = s.one("select staff_id from pii.staff where email = %s", email)
    papers = {band: sample_papers(s, band, educator) for band, _, _, educator, *_ in SEATS}
    to_try(s, papers)
    s.c.commit()


def to_try(s: "Story", papers: dict[str, Any]) -> None:
    """One event, "Try the console", with each seat's list in it: on her My jobs, and the event's page says who has done what."""
    from seed_story import school_day

    day = school_day(8)
    ev = s.as_(FOUNDER).one("select event_make('Try the console', %s, %s, null, null, '[]')", day, s.who[FOUNDER])
    count = 0
    for band, coordinator, _, educator, last, parent, child in SEATS:
        words = {"grade": f"Grade {band[1]}", "child": child, "last": last, "parent": parent}
        for who, jobs in ((educator, AS_EDUCATOR), (coordinator, AS_COORDINATOR)):
            for i, (title, how) in enumerate(jobs):
                due: dt.date = school_day(i // 2)
                t = s.as_(FOUNDER).one("select task_add(%s, %s, %s, null, %s, false, null)", title, s.who[who], due, ev)
                s.run("update task set how = %s where id = %s", Jsonb({"instructions": how.format(**words), "dos": [], "donts": []}), t)
                if title == UPLOAD and papers[band]:
                    s.run("update task set docs = %s where id = %s", Jsonb([{"document_id": str(papers[band]), "need": "reference"}]), t)
                count += 1
    print(f"to try: {count} tasks for {len(SEATS)} seats")


# ------------------------------------------------------------------------------------------------ filled-in papers, as a phone scans them

FONT = cv2.FONT_HERSHEY_SIMPLEX


def write(img: np.ndarray, cell: dict[str, float], text: str, scale: float, lean: float) -> None:
    """`text` in pencil in the middle of a box printed at `cell` (millimetres)."""
    x, y, w, h = (cell[k] * boxes.PPM for k in ("x", "y", "w", "h"))
    (tw, th), _ = cv2.getTextSize(text, FONT, scale, 5)
    at = (int(x + (w - tw) / 2 + R.uniform(-2, 2)), int(y + (h + th) / 2 + R.uniform(-3, 3) + lean))
    shade = R.randint(45, 75)
    cv2.putText(img, text, at, FONT, scale, (shade, shade, shade), 5, cv2.LINE_AA)


def as_scanned(img: np.ndarray) -> bytes:
    """A page as a phone's scan app hands it over: a little turned, a little soft, compressed."""
    h, w = img.shape[:2]
    turn = cv2.getRotationMatrix2D((w / 2, h / 2), R.uniform(-0.8, 0.8), 0.985)
    img = cv2.GaussianBlur(cv2.warpAffine(img, turn, (w, h), borderValue=(236, 236, 236)), (3, 3), 0)
    ok, jpg = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 60])
    if not ok:
        raise RuntimeError("the page could not be made a picture")
    return jpg.tobytes()


def answer(response: dict[str, Any], sure: float) -> str:
    """What this child writes: the right answer, a mistake children make on this sum, or nothing."""
    roll = R.random()
    if roll < sure:
        return str(response["answer"])
    wrong = [str(v) for m, v in (response.get("misconceptions") or {}).items() if m != "M_WRONG_OP" and str(v) != str(response["answer"])]
    return "" if roll > 0.96 or not wrong else R.choice(wrong)


def sample_papers(s: "Story", band: str, educator: str) -> Any:
    """Six children's copies of one worksheet, printed through the site's own door and filled in, as one PDF under School documents.
    → the document's id, or None when none could be made."""
    import seed_classes

    skill, level = seed_classes.SAMPLE[band]
    code = s.one(
        "select code from sheet_template where source = 'library' and retired_at is null and band = %s and skill_set_code = %s and difficulty = %s"
        " and not exists (select 1 from sheet_instance i where i.sheet_template_id = sheet_template.id) order by code limit 1",
        band, skill, level,
    )  # fmt: skip
    if not code:
        print(f"  no sample papers for {band}: no worksheet {skill} {level}")
        return None
    kids = s.kids[f"{band} Gurukul"][:6]
    week = "{}-W{:02d}".format(*dt.datetime.now(dt.UTC).date().isocalendar()[:2])
    out = pymupdf.open()
    with tempfile.TemporaryDirectory() as d:
        folder = Path(d) / "papers"
        try:
            handout.for_children(s.c, code, [k["id"] for k in kids], week, f"{educator}@example.test", folder)
        except Exception as e:  # a runner with no browser: the rest of the school stands without the sample papers
            if "Executable doesn't exist" not in str(e):
                raise
            s.c.rollback()
            print("  no sample papers: this machine has no browser to print with")
            return None
        rows = s.c.execute(
            "select i.qr_code, i.key, t.item_ids from sheet_instance i join sheet_template t on t.id = i.sheet_template_id"
            " where t.code = %s and i.child_id = any(%s) order by array_position(%s::uuid[], i.child_id)",
            (code, [k["id"] for k in kids], [k["id"] for k in kids]),
        ).fetchall()
        for r in rows:
            sure, scale, lean = R.uniform(0.55, 0.95), R.uniform(2.2, 2.7), R.uniform(-3, 3)
            told = {
                (x["item_key"], y["rid"]): answer(y, sure)
                for x in s.c.execute("select item_key, responses from item where id = any(%s)", (r["item_ids"],)).fetchall()
                for y in x["responses"]
            }
            for n, img in enumerate(render_pdf.render(folder / f"{r['qr_code']}.pdf", dpi=boxes.PPM * 25.4), 1):
                img = img.copy()
                runs, _ = geometry.cells_of(r["key"]["geometry"], n)
                for (item, rid), run in runs.items():
                    for cell, digit in zip(run, told.get((item, rid), "").rjust(len(run)), strict=False):
                        if digit.strip():
                            write(img, cell, digit, scale, lean)
                page = out.new_page(width=595, height=842)
                page.insert_image(page.rect, stream=as_scanned(img), keep_proportion=True)
    # the copies stay on this machine: the demo site holds the filled-in ones, as a file to download
    s.run("update sheet_instance set pdf_path = null where qr_code = any(%s)", [r["qr_code"] for r in rows])
    body = out.tobytes(garbage=3, deflate=True)
    grade = f"Grade {band[1]}"
    doc = s.as_("demo.coordinator").one(
        "select document_add(%s, 'Try the console', null, %s, '{}', %s, 'application/pdf', %s)",
        f"Sample filled-in papers, {grade}",
        "Six made-up children's maths papers, filled in. Download the file, then Assessments, Upload papers, and drop it in to see it read and marked.",
        f"sample-papers-{grade.lower().replace(' ', '-')}.pdf", body,
    )  # fmt: skip
    print(f"sample papers, {grade}: {len(rows)} children, {out.page_count} pages, {len(body) // 1024} KB")
    s.c.commit()
    return doc
