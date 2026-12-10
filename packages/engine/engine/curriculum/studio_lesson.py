"""One lesson in the Curriculum Studio (#1396, ADR 0211, drawing s5): read in Engage → Understand → Connect order (ADR 0195
item 6), with code's checks over its words as they stand now, the checker's note, and the questions of its objective at
each level. Signing is `sign`, by ADR 0200's rule (`lessons.sign_pre_educator`); a line is edited through `studio_fix`."""

from typing import Any, LiteralString

from engine.core import db, history
from engine.curriculum import lessons
from engine.curriculum.studio import OLD_NAMES, Refused
from engine.skills.lesson_maths import evaluate, wrong_equations
from engine.skills.rules import banned
from engine.w2_print.focus_paper import question_text

PARTS = ("engage", "understand", "connect")

_LESSON: LiteralString = (
    "select l.code, l.lo_code as lo, lo.title as objective, coalesce(old.names, '{}') as old_names, l.unit_code as unit,"
    " u.title as unit_title, l.title, l.outcome, l.engage_kind, l.engage, l.understand, l.connect, l.misconception,"
    " l.response, l.materials, l.minutes, l.status, l.pre_educator, l.made_by, l.checked_by, l.signed_by, l.signed_at,"
    " l.countersigned_by, l.countersigned_at, l.as_made, l.created_at, l.updated_at, md5(l::text) as seen"
    " from lesson l join curriculum_unit u on u.tenant_id = l.tenant_id and u.code = l.unit_code"
    " join learning_objective lo on lo.tenant_id = l.tenant_id and lo.code = l.lo_code" + OLD_NAMES + ""
    " where l.tenant_id = %(t)s and l.code = %(code)s and u.subject_code = %(subject)s and u.grade = %(grade)s"
)


def the_build(conn: db.Conn, tenant: db.Id, build_id: str) -> dict[str, Any]:
    """The build's subject and grade; refused (404) when the school has no such build."""
    found = conn.execute(
        "select id::text as id, subject_code, grade from curriculum_build where tenant_id = %s and id::text = %s",
        (tenant, build_id),
    ).fetchone()
    if found is None:
        raise Refused(404, "The school has no such curriculum.")
    return found


def row(conn: db.Conn, tenant: db.Id, build: dict[str, Any], code: str, lock: bool = False) -> dict[str, Any]:
    """Lesson `code` when it is one of the build's (a unit of its subject and grade); refused (404) otherwise. `lock`:
    the lesson's row is held until the caller's transaction ends, so no one signs or changes it in between. `seen` is
    a fingerprint of the whole row: any change to the lesson, by any writer, changes it."""
    q: LiteralString = _LESSON + " for update of l" if lock else _LESSON
    found = conn.execute(
        q, {"t": tenant, "code": code, "subject": build["subject_code"], "grade": build["grade"]}
    ).fetchone()
    if found is None:
        raise Refused(404, f"{code} is not a lesson of this curriculum.")
    return found


def lesson(
    conn: db.Conn, tenant: db.Id, build_id: str, code: str, who: db.Id | None = None
) -> dict[str, Any]:
    """Lesson `code` of build `build_id` as the page shows it: its objective (beside the names educators taught it by),
    its unit, its three parts in order, its mistake and what to say back, its materials and where it stands."""
    build = the_build(conn, tenant, build_id)
    r = row(conn, tenant, build, code)
    return {
        "code": r["code"],
        "build": build["id"],
        "subject": build["subject_code"],
        "grade": build["grade"],
        "lo": r["lo"],
        "objective": r["objective"],
        "old_names": list(r["old_names"]),
        "unit": r["unit"],
        "unit_title": r["unit_title"],
        "title": r["title"],
        "outcome": r["outcome"],
        "engage_kind": r["engage_kind"],
        "parts": [{"part": p, "minutes": r[p].get("minutes"), "steps": list(r[p]["steps"])} for p in PARTS],
        "misconception": r["misconception"],
        "response": r["response"],
        "materials": list(r["materials"]),
        "minutes": r["minutes"],
        "status": r["status"],
        "pre_educator": r["pre_educator"],
        "checks": checks(r),
        # who checked it; the checker keeps no note, so none is shown (never made-up words)
        "checker": {"by": r["checked_by"]} if r["checked_by"] else None,
        "questions": questions(conn, tenant, r["lo"]),
        "queue": queue(conn, tenant, build, r["code"]),
        "signing": signing(conn, tenant, build, r, who),
    }


def _check(name: str, faults: list[str], fine: str) -> dict[str, Any]:
    return {"name": name, "ok": not faults, "says": "; ".join(faults) if faults else fine}


def checks(r: dict[str, Any]) -> list[dict[str, Any]]:
    """Code's checks over the lesson's words as they stand now, so a line a person changed is checked as it reads: the
    three parts in order, the minutes adding up, no book before Connect, every sum true (the worked examples and every
    `a + b = c` in a line, worked out by code) and the school's words. The lesson skill's own lists say the words."""
    lists = lessons.skill()["lists"]
    remainder = "remainder" in (r["objective"] or "").lower()
    lines = [s for p in PARTS for s in r[p]["steps"]]
    worked = (r["as_made"] or {}).get("worked_examples", [])

    def right(ex: dict[str, Any]) -> bool:
        try:
            return evaluate(ex["expr"], remainder) == str(ex.get("answer"))
        except ValueError:
            return False

    sums = [f"{ex['expr']!r} does not work out to {ex.get('answer')!r}" for ex in worked if not right(ex)]
    sums += [f"{eq!r} is wrong" for t in [*lines, r["response"]] for eq in wrong_equations(t, remainder)]
    minutes = [r[p].get("minutes") or 0 for p in PARTS]
    everything = " ".join([r["title"], r["outcome"], *lines, r["misconception"], r["response"]])
    return [
        _check(
            "Engage, Understand, Connect in order",
            [p.capitalize() + " has no step" for p in PARTS if not r[p]["steps"]],
            "Three parts, each with its steps",
        ),  # fmt: skip
        _check(
            "Minutes add up",
            []
            if sum(minutes) == r["minutes"]
            else [f"the parts add up to {sum(minutes)}, the lesson says {r['minutes']}"],
            f"{' + '.join(map(str, minutes))} = {r['minutes']} minutes",
        ),
        _check(
            "No book before Connect",
            [
                f"{p.capitalize()} names {b!r}"
                for p in ("engage", "understand")
                for b in banned(" ".join(r[p]["steps"]), lists["book_words"])
            ],  # fmt: skip
            "The book comes only in Connect",
        ),
        _check("Sums worked out by code", sums, f"{len(worked)} of {len(worked)} worked sums correct"),
        _check(
            "The school's words",
            [
                f"{b!r}: the school says {lists['school_words'][b]!r}"
                for b in banned(everything, list(lists["school_words"]))
            ],
            "Only the school's words",
        ),
    ]


_LEVELS = """
select d.code as level, count(io.item_id)::int as count, f.fmt, f.stem, f.spec
from difficulty d
left join item_objective io on io.tenant_id = d.tenant_id and io.difficulty = d.code and io.lo_code = %(lo)s
left join lateral (
  select i.fmt, i.stem, i.spec from item_objective x join item i on i.id = x.item_id and i.tenant_id = x.tenant_id
  where x.tenant_id = d.tenant_id and x.difficulty = d.code and x.lo_code = %(lo)s order by i.item_key limit 1
) f on true
where d.tenant_id = %(t)s group by d.code, d.ord, f.fmt, f.stem, f.spec order by d.ord"""


def questions(conn: db.Conn, tenant: db.Id, lo: str) -> list[dict[str, Any]]:
    """The active questions of objective `lo` through its kinds' live links (`item_objective`), at each of the school's
    levels in order (Easy, Medium, Hard, Advance: the `difficulty` table), each with the first by key as its example.
    One query, the school's own rows only."""
    return [
        {
            "level": r["level"],
            "count": r["count"],
            "example": question_text(r) if r["fmt"] is not None else None,
        }
        for r in conn.execute(_LEVELS, {"t": tenant, "lo": lo}).fetchall()
    ]


_WAITING = """
select l.code, extract(day from now() - case when l.status = 'signed' then l.signed_at else l.created_at end)::int
       as days
from lesson l join curriculum_unit u on u.tenant_id = l.tenant_id and u.code = l.unit_code
where l.tenant_id = %(t)s and u.subject_code = %(subject)s and u.grade = %(grade)s
  and (l.status = 'checked' or (l.status = 'signed' and not %(alone)s))
order by case when l.status = 'signed' then l.signed_at else l.created_at end, l.code"""


def queue(conn: db.Conn, tenant: db.Id, build: dict[str, Any], code: str) -> dict[str, Any]:
    """The build's lessons waiting for a signature (checked; an educator's signature waiting for the countersign once the
    setting is off), oldest first (goal C1: nothing waits past 7 days): how many, where this lesson is (None when it is
    not waiting), how many days the oldest has waited, and the lessons before and after it."""
    alone = lessons.single_signer(conn, tenant)
    waiting = conn.execute(
        _WAITING, {"t": tenant, "subject": build["subject_code"], "grade": build["grade"], "alone": alone}
    ).fetchall()
    codes = [w["code"] for w in waiting]
    at = codes.index(code) if code in codes else None
    return {
        "waiting": len(codes),
        "at": None if at is None else at + 1,
        "oldest_days": waiting[0]["days"] if waiting else None,
        "previous": codes[at - 1] if at else None,
        "next": codes[at + 1] if at is not None and at + 1 < len(codes) else None,
    }


def version(conn: db.Conn, tenant: db.Id, code: str) -> int:
    """The lesson as it stands: 1 as the machine made it, one more for each person's fix to it since (the fix log)."""
    return (
        1
        + db.one(
            conn,
            "select count(*) as n from curriculum_fix where tenant_id = %s and target_table = 'lesson' and target_key = %s",
            (tenant, code),
        )["n"]
    )


def _next(r: dict[str, Any], alone: bool) -> str | None:
    """What the lesson waits for: `sign` (checked), `countersign` (an educator signed, the setting off), or nothing."""
    if r["status"] == "checked":
        return "sign"
    if r["status"] == "signed" and not alone:
        return "countersign"
    return None


def _may(
    r: dict[str, Any], step: str | None, alone: bool, signer: str | None, who: db.Id | None, educator: bool
) -> bool:
    """ADR 0200 (setting on): only the named signer signs. ADR 0195 G2 (off): an educator who is not the named signer
    signs (an educator of a class of the lesson's grade), then the named signer, who did not sign it, countersigns."""
    if step is None or who is None or signer is None:
        return False
    named = signer == str(who)
    if alone or step == "countersign":
        return named and (step == "sign" or str(r["signed_by"]) != str(who))
    return not named and educator


def signing(
    conn: db.Conn, tenant: db.Id, build: dict[str, Any], r: dict[str, Any], who: db.Id | None
) -> dict[str, Any]:
    """Where the lesson's signatures stand: the mode the setting puts signing in, the subject's named signer, what the
    lesson waits for, whether `who` may give it, the version on the page (`version`, counted by fixes, for people, and
    `seen`, the row's fingerprint, which the page sends back with a signature), and who signed and countersigned when."""
    alone = lessons.single_signer(conn, tenant)
    signer = lessons.signer_of(conn, tenant, build["subject_code"])
    step = _next(r, alone)
    at = lambda v: v.isoformat() if v else None  # noqa: E731
    return {
        "mode": "pre_educator" if alone else "educator_then_countersign",
        "signer": signer,
        "next": step,
        "can_sign": _may(
            r, step, alone, signer, who, who is not None and lessons.educator_of(conn, tenant, r["code"], who)
        ),
        "version": version(conn, tenant, r["code"]),
        "seen": r["seen"],
        "signed_by": str(r["signed_by"]) if r["signed_by"] else None,
        "signed_at": at(r["signed_at"]),
        "countersigned_by": str(r["countersigned_by"]) if r["countersigned_by"] else None,
        "countersigned_at": at(r["countersigned_at"]),
    }


def sign(
    conn: db.Conn,
    tenant: db.Id,
    build_id: str,
    code: str,
    who: db.Id,
    seen: int,
    fingerprint: str,
) -> dict[str, Any]:
    """`who` signs lesson `code`, and only it, at version `seen` and `fingerprint`, the row as it was read (any
    change since, by anyone, refuses), by the setting's rule (ADR 0200 on: the named signer alone, live
    and marked pre-educator, `lessons.sign_pre_educator`; off: ADR 0195 G2, `lessons.sign_g2`). The lesson's row is
    locked from the read to the signature. Refused: 409 for a lesson changed since it was read, not waiting for a
    signature, or a signature that wrote nothing; 403 for the wrong person. The signature is kept with the version it
    signed (`change_log`, op `sign` or `countersign`). Returns where its signatures now stand."""
    build = the_build(conn, tenant, build_id)
    r = row(conn, tenant, build, code, lock=True)
    alone = lessons.single_signer(conn, tenant)
    step = _next(r, alone)
    if step is None:
        raise Refused(409, f"Lesson {code} is {r['status']}; it is not waiting for a signature.")
    signer = lessons.signer_of(conn, tenant, build["subject_code"])
    if not _may(r, step, alone, signer, who, lessons.educator_of(conn, tenant, code, who)):
        raise Refused(
            403, f"You may not {step} lesson {code}."
        )  # who may sign is asked first: a refusal tells nothing of the lesson
    if version(conn, tenant, code) != seen or fingerprint != r["seen"]:
        raise Refused(409, f"Lesson {code} changed since you read it; read it again before signing.")
    history.by(conn, f"staff:{who}", "a lesson signed in the Curriculum Studio")
    try:
        if alone:
            done = lessons.sign_pre_educator(conn, tenant, build["grade"], who, code, build["subject_code"])
            if done != 1:
                raise lessons.NotWaiting(f"Lesson {code} was not signed: it has no checker's pass.")
        else:
            lessons.sign_g2(conn, tenant, build["subject_code"], code, who)
    except lessons.NotAllowed as no:
        raise Refused(403, str(no)) from no
    except lessons.NotWaiting as no:
        raise Refused(409, str(no)[0].upper() + str(no)[1:]) from no
    after = row(conn, tenant, build, code)
    history.keep(
        conn,
        tenant,
        ("lesson", code, step),
        {"status": r["status"]},
        {
            "status": after["status"],
            "version": seen,
            "seen": r["seen"],
            "pre_educator": after["pre_educator"],
        },
        "curriculum.studio",
        "a lesson signed in the Curriculum Studio, at the version read",
        staff=who,
    )
    return signing(conn, tenant, build, after, who)
