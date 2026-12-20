"""The assistant's reads (ADR 0264): fixed SQL, run for one member of staff, giving the facts a question is answered from. The code
decides what is read and what the person may see; a model is only ever handed what is returned here. A child is a stand-in
("Child A"), and a fact never holds a name: the website puts the name back. Every fact keeps the record it came from, so the answer
can link to it (`source`: kind and id, which the website turns into a page of the console)."""

import datetime as dt
import re
from dataclasses import dataclass
from typing import Any

from engine.core import db
from engine.w2_print import educator_gate as gate
from engine.w2_print import k2_day, my_day

LESSONS_MOST = 12
TASKS_MOST = 15
STEPS_MOST = 20
SEEN_MOST = 10
LOOK_AHEAD = 7  # days "tomorrow" may move on, to the next day with a lesson


@dataclass
class Fact:
    id: str
    text: str
    source: dict[str, Any] | None = None


class Facts(list):
    """The facts of one answer, numbered F1, F2, … in the order they were added."""

    def add(self, text: str, source: dict[str, Any] | None = None) -> None:
        self.append(Fact(f"F{len(self) + 1}", " ".join(text.split()), source))


def day_words(on: dt.date) -> str:
    return f"{on:%A} {on.day} {on:%B %Y}"


# ---------------------------------------------------------------- lessons


def _lessons(conn: db.Conn, staff: Any, on: dt.date) -> dict | None:
    """The person's own lessons of a date, or None when no class is theirs (the school's timetable is not theirs to teach)."""
    try:
        got = my_day.read(conn, staff, on)
    except k2_day.Refused:
        return None
    return got if got["scope"] == "mine" else None


def teaching_day(conn: db.Conn, staff: Any, start: dt.date, forward: bool) -> tuple[dt.date, dict | None]:
    """The day asked about with its lessons; for "tomorrow" the next day with one, within a week."""
    for i in range(LOOK_AHEAD if forward else 1):
        on = start + dt.timedelta(days=i)
        got = _lessons(conn, staff, on)
        if got and got["lessons"]:
            return on, got
    return start, None


def _lesson_line(x: dict) -> str:
    c = x["class"]
    what = (
        x["activity"]["name"]
        if x.get("activity") and x["activity"].get("name")
        else x["name"] or "no activity chosen yet"
    )
    end = f"-{x['ends_at']}" if x.get("ends_at") else ""
    return f"{x['starts_at']}{end}, {c['grade']} {c['section']}, {x['subject']}: {what}"


def plan_facts(conn: db.Conn, staff: Any, on: dt.date, forward: bool) -> Facts:
    facts = Facts()
    day, got = teaching_day(conn, staff, on, forward)
    if not got:
        return facts
    if day != on:
        facts.add(f"You have no lessons on {day_words(on)}. The next day with lessons is {day_words(day)}.")
    facts.add(f"These are your lessons on {day_words(day)}.")
    for x in got["lessons"][:LESSONS_MOST]:
        facts.add(
            _lesson_line(x),
            {"kind": "lesson", "id": x["session_id"], "day": day.isoformat(), "label": _lesson_line(x)},
        )
    return facts


def _picked(lessons: list[dict], question: str) -> dict | None:
    """The lesson the question names by its subject or activity, else the first with an activity."""
    low = question.lower()
    with_activity = [x for x in lessons if x.get("activity") and x["activity"].get("code")]
    for x in with_activity:
        names = [str(x["subject"] or ""), str(x["activity"].get("name") or "")]
        if any(n and n.lower() in low for n in names):
            return x
    return with_activity[0] if with_activity else None


def howto_facts(conn: db.Conn, staff: Any, on: dt.date, forward: bool, question: str) -> Facts:
    facts = Facts()
    day, got = teaching_day(conn, staff, on, forward)
    lesson = _picked(got["lessons"], question) if got else None
    if not lesson:
        return facts
    klass = next(c for c in k2_day.my_classes(conn, staff, day) if c["id"] == lesson["class"]["id"])
    one = k2_day.period_activity(conn, klass, day, lesson["period_id"])
    a = one["activity"]
    if not a:
        return facts
    src = {
        "kind": "lesson",
        "id": lesson["session_id"],
        "day": day.isoformat(),
        "label": _lesson_line(lesson),
    }
    if day != on:
        facts.add(f"You have no lessons on {day_words(on)}. The next day with lessons is {day_words(day)}.")
    facts.add(f"The lesson is {_lesson_line(lesson)} on {day_words(day)}.", src)
    for label, value in (
        ("What it is for", a["outcome"]),
        ("Steps", a["steps"]),
        ("Materials", a["materials_text"]),
    ):
        if value:
            facts.add(f"{label}: {value}", src)
    if a["materials"]:
        facts.add("Material codes: " + ", ".join(a["materials"]), src)
    if a["objectives"]:
        facts.add("Learning objectives: " + "; ".join(a["objectives"]), src)
    for n, words in enumerate(a["levels"]):
        if words:
            facts.add(f"Rubric level {n}: {words}", src)
    return facts


# ---------------------------------------------------------------- tasks


def pending_facts(conn: db.Conn, staff: Any, today: dt.date) -> Facts:
    facts = Facts()
    rows = conn.execute(
        "select t.id::text as id, t.title, t.due_on, t.state, t.urgent, e.name as event from task t"
        " left join school_event e on e.id = t.event_id where t.owner_id = %s and t.state <> 'done'"
        " order by t.due_on nulls last, t.created_at",
        (staff,),
    ).fetchall()
    for r in rows[:TASKS_MOST]:
        due = "no date" if r["due_on"] is None else f"due {day_words(r['due_on'])}"
        late = f", {(today - r['due_on']).days} days late" if r["due_on"] and r["due_on"] < today else ""
        line = f"Task: {r['title']} ({due}{late}, {r['state']}{', urgent' if r['urgent'] else ''}{', for ' + r['event'] if r['event'] else ''})"
        facts.add(line, {"kind": "task", "id": r["id"], "label": r["title"]})
    if len(rows) > TASKS_MOST:
        facts.add(f"{len(rows)} tasks are open in all; the {TASKS_MOST} nearest are listed.")
    return facts


# ---------------------------------------------------------------- events and playbooks


def _score(name: str, tokens: list[str]) -> int:
    low = name.lower()
    return sum(1 for t in tokens if t in low)


def _steps(conn: db.Conn, playbook: str, roles: dict[str, str]) -> list[str]:
    out = []
    for n, s in enumerate(
        conn.execute(
            "select title, role_code, days_before, instructions, dos, donts from playbook_step"
            " where playbook_id = %s and removed_at is null order by ord limit %s",
            (playbook, STEPS_MOST),
        ).fetchall(),
        1,
    ):
        line = (
            f"Step {n}: {s['title']} ({roles.get(s['role_code'], 'anyone')}, {s['days_before']} days before)"
        )
        for part, words in (
            ("", s["instructions"]),
            ("Do: ", "; ".join(s["dos"])),
            ("Don't: ", "; ".join(s["donts"])),
        ):
            if words:
                line += f". {part}{words}"
        out.append(line)
    return out


def instruction_facts(conn: db.Conn, tenant: db.Id, question: str, stop: list[str]) -> Facts:
    facts = Facts()
    tokens = [w for w in re.findall(r"[a-z]{3,}", question.lower()) if w not in stop]
    if not tokens:
        return facts
    roles = {
        r["code"]: r["label"]
        for r in conn.execute("select code, label from role where tenant_id = %s", (tenant,)).fetchall()
    }
    events = [
        e
        for e in conn.execute(
            "select e.id::text as id, e.name, e.on_date, e.state, e.playbook_id::text as playbook,"
            " (select count(*) from task t where t.event_id = e.id) as tasks,"
            " (select count(*) from task t where t.event_id = e.id and t.state = 'done') as done"
            " from school_event e where e.tenant_id = %s order by e.on_date desc limit 200",
            (tenant,),
        ).fetchall()
        if _score(e["name"], tokens)
    ]
    events.sort(key=lambda e: -_score(e["name"], tokens))
    books = [
        p
        for p in conn.execute(
            "select id::text as id, name, purpose from playbook where tenant_id = %s and removed_at is null",
            (tenant,),
        ).fetchall()
        if _score(p["name"], tokens)
    ]
    books.sort(key=lambda p: -_score(p["name"], tokens))
    for e in events[:1]:
        src = {"kind": "event", "id": e["id"], "label": e["name"]}
        facts.add(
            f"Event {e['name']} is on {day_words(e['on_date'])} ({e['state']}); {e['tasks']} tasks, {e['done']} done.",
            src,
        )
        if e["playbook"] and not books:
            books = [dict(zip(("id", "name", "purpose"), (e["playbook"], e["name"], None), strict=True))]
    for p in books[:1]:
        src = {"kind": "playbook", "id": p["id"], "label": p["name"]}
        facts.add(f"Playbook {p['name']}" + (f": {p['purpose']}" if p.get("purpose") else "."), src)
        for line in _steps(conn, str(p["id"]), roles):
            facts.add(line, src)
    return facts


# ---------------------------------------------------------------- one child


def allowed_children(conn: db.Conn, staff: Any, today: dt.date) -> dict[str, dict]:
    """The children the person may be told about: those enrolled in a class they hold, or every child for those who read the
    whole school (`educator_gate.sees_all`). id → class and roll number, for the link."""
    if gate.sees_all(conn, staff):
        rows = conn.execute(
            "select id::text as id, class_id::text as class_id, roll_no from child_now where active"
        ).fetchall()
    else:
        held = [c["id"] for c in gate.held(conn, staff, today)]
        rows = conn.execute(
            "select id::text as id, class_id::text as class_id, roll_no from child_now where active and class_id = any(%s::uuid[])",
            (held,),
        ).fetchall()
    return {r["id"]: r for r in rows}


def child_candidates(
    conn: db.Conn, tenant: db.Id, actor: str, words: list[str], allowed: list[str]
) -> set[str]:
    """The allowed children the matched name words name (through the logged pii door, which is told only the allowed ids): those every
    word names, else any word's."""
    per = [
        {
            str(r["id"])
            for r in conn.execute(
                "select pii.ask_find_children(%s, %s, %s::uuid[], %s) as id", (tenant, w, allowed, actor)
            ).fetchall()
        }
        for w in words
    ]
    if not per:
        return set()
    both = set.intersection(*per)
    return both or set.union(*per)


def child_facts(conn: db.Conn, child: dict, stand_in: str) -> Facts:
    facts = Facts()
    src = {
        "kind": "child",
        "id": child["id"],
        "class_id": child["class_id"],
        "roll": child["roll_no"],
        "label": f"{stand_in}'s page",
    }
    rows = conn.execute(
        "select o.observed_at::date as d, coalesce(a.name, o.activity_code) as activity, o.outcome, o.reached_level"
        " from activity_observation o left join activity a on a.tenant_id = o.tenant_id and a.code = o.activity_code"
        " where o.child_id = %s and not exists (select 1 from activity_observation n where n.supersedes = o.id)"
        " order by o.observed_at desc limit %s",
        (child["id"], SEEN_MOST),
    ).fetchall()
    if not rows:
        return facts
    counts: dict[str, int] = {}
    for r in rows:
        counts[r["outcome"]] = counts.get(r["outcome"], 0) + 1
    facts.add(
        f"{stand_in}: the last {len(rows)} things recorded were "
        + ", ".join(f"{n} {k.replace('_', ' ')}" for k, n in counts.items())
        + ".",
        src,
    )
    for r in rows:
        level = "" if r["reached_level"] is None else f", reached level {r['reached_level']}"
        facts.add(
            f"{stand_in}, {day_words(r['d'])}: {r['activity']}, {r['outcome'].replace('_', ' ')}{level}.", src
        )
    return facts


def role_codes(conn: db.Conn, staff: Any, today: dt.date) -> set[str]:
    """The role of the person's staff row and every role they hold by an open grant today (`internal.my_roles`)."""
    got = {
        r["code"]
        for r in conn.execute(
            "select s.role_code as code from staff s where s.id = %s and s.role_code is not null"
            " union select g.role_code from staff_role_grant g where g.staff_id = %s and g.valid_from <= %s"
            " and (g.valid_to is null or g.valid_to > %s)",
            (staff, staff, today, today),
        ).fetchall()
    }
    return got
