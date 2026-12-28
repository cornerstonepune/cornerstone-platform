"""N5 — papers for any children of one class at once (goal m3-the-maker).

Nimish, 2026-09-30: a class practice, a class assessment or a home assessment, for the children an educator picks,
made one of three ways:

- `same`, one paper for all ("the same skill paper for multiple children"): the same questions on every child's
  copy, none that any of them was given in the last `exposure.days` days;
- `each`, the same skill and level with different questions ("choose the right skill and the grade level, and then
  choose the children and generate different questions"): each child's own draw, no two sharing a question;
- `own`, each child's own ("individual papers for each child"): the next step their graph shows
  (`focus_paper.home_area`), which the educator may change for any child.

Every paper is drawn and printed as a child's home paper is (`focus_paper`): a template of its own, its own code, its
questions recorded as seen, its kind, class and week on the copy, approved in the educator's name — so it lands in
Papers and in the class's pack for that week and kind. `plan` writes nothing and is exactly what `make` prints. A home
assessment made again the same week replaces the earlier one as the week's (`focus_paper.approved`), whoever chose it.
"""

import random
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from engine.core import weeks
from engine.w2_print import focus_paper, pack, shelf
from engine.w2_print import seen as shown

KINDS = {
    "practice": "class practice",
    "assessment": "class assessment",
    "evaluation": "evaluation",
    "focus": "home assessment",
}
WAYS = ("same", "each", "own")
# how the page says it was chosen: from the child's own papers, or by the educator
HOW = {"graph": focus_paper.HOW["focus"], "educator": focus_paper.HOW["custom"]}
# a child with no next step of their own: too little checked work, or nothing left in their skill they have not seen
NO_STEP = "no next step to go on yet: too few checked answers, or no question left they were not given lately — choose one"
ROLL = "roll_order(c.roll_no), c.roll_no"


def _class(conn, section: str, children: list) -> list:
    """The picked children in roll order: every one on the roll, and every one in `section`."""
    if not children:
        raise ValueError("pick at least one child")
    rows = conn.execute(
        f"select c.id, c.roll_no, c.section from child_now c where c.id = any(%s::uuid[]) and c.active order by {ROLL}",
        (list(children),),
    ).fetchall()
    if len(rows) != len(set(map(str, children))):
        raise ValueError("pick children who are on the roll")
    away = [r["roll_no"] for r in rows if r["section"] != section]
    if away:
        raise ValueError(f"not in {section}: roll {', '.join(away)} — one class at a time")
    return rows


def _for_all(conn, kids, week: str, ask: list, draw: int = 0) -> dict:
    """One paper for every child: the areas asked for, filled first with questions none of them was given lately, then
    with those given longest ago (ADR 0080) — refused whole only when a level holds too few at all."""
    whose = [str(k["id"]) for k in kids]
    rng = random.Random("|".join([week, *sorted(whose), *([str(draw)] if draw else [])]))
    # the educator's choice decides, whatever the class's grade and whether it was taught it (L7, ADR 0081)
    return focus_paper.drawn(conn, whose, focus_paper._asked(conn, [], ask), rng)


def plan(conn, section, children, week, kind, way, ask=None, changed=None, draw=0) -> dict:
    """Each picked child's paper, question by question, in roll order, and each child whose paper cannot be made,
    with why. Nothing is written. `changed`: {child: areas} an educator put in place of that child's own next step.
    `draw`: the educator's "different questions", every paper drawn again (goals/preview-before-print.yaml)."""
    if kind not in KINDS:
        raise ValueError(
            f"a paper is a class practice, a class assessment or a home assessment, or an evaluation, not {kind!r}"
        )
    if way not in WAYS:
        raise ValueError(
            f"make one paper for all, the same skill for each, or each child's own — not {way!r}"
        )
    # a changed child's paper is as long as a home paper (`assemble.items_per_sheet`) unless its length is given
    n_home = shelf.home_length(conn)
    changed = {str(k): [{**a, "n": a.get("n") or n_home} for a in v] for k, v in (changed or {}).items() if v}
    if way != "own" and not ask:
        raise ValueError("choose a skill, its level and how many questions")
    if changed and way != "own":
        raise ValueError("a change for one child is for each child's own next step")
    kids = _class(conn, section, children)
    if set(changed) - {str(k["id"]) for k in kids}:
        raise ValueError("a change names a child who is not picked")
    with shelf.one_batch():
        return _plan(conn, kids, section, week, kind, way, ask, changed, draw)


def _plan(conn, kids, section, week, kind, way, ask, changed, draw=0) -> dict:
    shared = _for_all(conn, kids, week, ask, draw) if way == "same" else None
    papers, refused, taken = [], [], set()
    for k in kids:
        cid = str(k["id"])
        try:
            mine = changed.get(cid) or (ask if way == "each" else None)
            p = shared or focus_paper.plan(conn, cid, week, mine, frozenset(taken), draw)
            if not p["n"]:
                raise ValueError(NO_STEP)
        except ValueError as e:
            refused.append({"child_id": cid, "roll_no": k["roll_no"], "why": str(e)})
            continue
        if not shared:  # no two children of the batch share a question, but for one paper for all
            taken.update(q["id"] for a in p["areas"] for q in a["questions"])
        chosen = "graph" if way == "own" and cid not in changed else "educator"
        papers.append(
            {"child_id": cid, "roll_no": k["roll_no"], "chosen": chosen, "areas": p["areas"], "n": p["n"]}
        )
    return {"section": section, "week": week, "kind": kind, "way": way, "papers": papers, "refused": refused}


def make(
    conn,
    section,
    children,
    week,
    kind,
    way,
    by,
    ask=None,
    changed=None,
    draw=0,
    seen=None,
    approve=True,
    title=None,
) -> dict:
    """`by` approves every paper `plan` shows, and each prints with its own code. Refused whole, naming each child
    whose paper cannot be made, rather than printing some of the class, or when the papers are no longer the `draw`
    the educator saw (`seen`, `seen.check`). With `approve` false the papers are made and wait: approved by no one,
    given to no one, until `edit_paper.approve`. `title`: the educator's own name, printed at the top of every paper in
    place of the kind's (ADR 0249)."""
    title = focus_paper.own_title(title)
    if not by:
        raise ValueError("a paper is approved in a person's name")
    # one batch at a time for a child: two educators' clicks together cannot print a child's paper at the same instant
    conn.execute("select id from child where id = any(%s::uuid[]) order by id for update", (list(children),))
    p = plan(conn, section, children, week, kind, way, ask, changed, draw)
    if p["refused"]:
        raise ValueError("; ".join(f"roll {r['roll_no']}: {r['why']}" for r in p["refused"]))
    shown.check(p["papers"], seen)
    with sync_playwright() as pw:
        made = [
            focus_paper.print_paper(
                conn, x["child_id"], week, by, kind, x, HOW[x["chosen"]], pw, waiting=not approve, title=title
            )
            for x in p["papers"]
        ]
    return {
        "qrs": [m["qr"] for m in made],
        "papers": len(made),
        "pages": sum(m["pages"] for m in made),
        "approved": approve,
    }


def make_listed(conn, papers: list[dict], by: str) -> dict:
    """Papers whose questions were already chosen and looked at outside the console (the January 2027 evaluations): each
    `{child, week, kind, title, group, items}` is made with exactly its questions, in that order, and waits for approval
    (`edit_paper.approve`). A class's papers of one `group` ("Paper 1") are one assessment on the website (`setKeySql`). All of them or none. One already made for that child, week and kind with the same questions
    is left as it is, so the same list sent twice makes its papers once."""
    if not by.strip():
        raise ValueError("a paper is made in a person's name")
    made, already = [], []
    with sync_playwright() as pw:
        for x in papers:
            where = f"child {x['child']}"
            if x["kind"] not in KINDS:
                raise ValueError(f"{where}: no kind of paper {x['kind']!r}")
            child, ids = str(x["child"]), list(x["items"])
            if not conn.execute("select 1 from child_now where id = %s and active", (child,)).fetchone():
                raise ValueError(f"{where}: not on the roll")
            ready = conn.execute("select id from drawable_item where id = any(%s::uuid[])", (ids,)).fetchall()
            if not ids or len(ready) != len(ids):
                raise ValueError(f"{where}: {len(ready)} of its {len(ids)} questions are ready in the bank")
            conn.execute("select id from child where id = %s for update", (child,))
            same = conn.execute(
                "select si.qr_code from sheet_instance si join sheet_template t on t.id = si.sheet_template_id"
                " where si.child_id = %s and si.week = %s and si.kind = %s and si.print_status <> 'void'"
                " and t.item_ids = %s::uuid[]",
                (child, weeks.day(x["week"]), x["kind"], ids),
            ).fetchone()
            if same:
                already.append(same["qr_code"])
                continue
            p = {"areas": [{"name": x["group"], "level": "each question at its own level"}]}
            how = HOW["educator"]
            out = focus_paper.print_paper(
                conn, child, x["week"], by, x["kind"], p, how, pw, ids=ids, waiting=True, title=x["title"]
            )
            made.append(out["qr"])
    return {"made": made, "already": already}


def pdf(conn, qrs: list) -> bytes:
    """The papers `qrs` as printed, one after another in class and roll order, as one PDF. Refuses a paper not
    approved for print, or not rendered on this machine: a batch with a hole in it is not the batch."""
    rows = conn.execute(
        "select si.qr_code, si.print_status, si.pdf_path from sheet_instance si"
        f" left join child_now c on c.id = si.child_id where si.qr_code = any(%s) order by si.section, {ROLL}",
        (list(qrs),),
    ).fetchall()
    if not qrs or len(rows) != len(set(qrs)):
        raise LookupError("no such paper")
    waiting = [r["qr_code"] for r in rows if r["print_status"] in ("new", "void")]
    if waiting:
        raise ValueError(f"not approved for print: {', '.join(waiting)}")
    with tempfile.TemporaryDirectory() as tmp:
        return pack.merged(rows, Path(tmp) / "papers.pdf").read_bytes()
