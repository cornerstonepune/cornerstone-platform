"""Work nudges, the evening note and the asker's alerts, the runner (ADR 0265). `evening.py` plans (pure); this reads the rows,
sends a push through `sending.py` with the words of the message templates (ADR 0258) and records each step the moment it is done:

- the evening note, a `change_log` row per person per day (table_name "work_evening"), so it goes once a day;
- an asker's alert in `task.alerted` (`asker_done`, `asker_late`), once per task per event.
"""

import datetime as dt
import json
import logging
from typing import Any
from zoneinfo import ZoneInfo

from engine.core import db, templates
from engine.work import evening, nudges, sending
from engine.work.school import eligible, is_school_day
from engine.work.sending import Ways

log = logging.getLogger("engine.work")
EVENING_TABLE = "work_evening"
LATE_WINDOW_DAYS = (
    7  # a task that went late long ago is history, not news (the migration also marks those as told)
)


class Telling:
    """One minute's state for the evening note and the asker's alerts: where things go and what the school's day is."""

    def __init__(
        self,
        conn: db.Conn,
        tenant: db.Id,
        now: dt.datetime,
        ways: Ways,
        commit: bool,
        zone: str,
        devices: dict,
    ):
        self.conn, self.tenant, self.now, self.ways, self.commit = conn, tenant, now, ways, commit
        self.zone, self.devices = zone, devices
        self.today = now.astimezone(ZoneInfo(zone)).date()

    def push(self, staff: Any, body: dict) -> int:
        return sending.send_push(self.conn, self.tenant, self.ways, staff, self.devices, body)

    def template(self, key: str, values: dict[str, Any]) -> tuple[str, str]:
        """A push's title and body from its message template (ADR 0258): `message.<key>.push`, the school's or the seeded one."""
        subject, body = templates.render(templates.get(self.conn, f"{key}.push", self.tenant), values)
        return subject or "", body

    def evening_note(self, a: nudges.Action) -> bool:
        """Tomorrow's note by push → whether a push went. A person with nothing on tomorrow is only recorded for the day."""
        ev = a.evening
        assert ev is not None
        sent: list[str] = []
        if not ev.empty():
            lines = [
                self.template(k, v)[1]
                for k, v, have in (
                    ("work_evening_lessons", {"n": ev.lessons}, ev.lessons),
                    ("work_evening_cover", {"what": ", ".join(ev.covers)}, ev.covers),
                    *(
                        ("work_evening_duty", {"title": t, "time": evening.clock_words(at)}, True)
                        for t, at in ev.duties
                    ),
                    ("work_evening_tasks", {"n": ev.tasks}, ev.tasks),
                )
                if have
            ]
            title, body = self.template(
                "work_evening", {"day": ev.day.strftime("%A"), "lines": " · ".join(lines)}
            )
            if self.push(
                a.staff_id,
                {
                    "title": title,
                    "body": body,
                    "url": "/my-day?show=onme",
                    "tag": f"work-evening-{self.today.isoformat()}",
                },
            ):
                sent.append("push")
            if not sent:
                return False  # no device took it: the next minute tries again until the evening is over
        self.log(
            EVENING_TABLE,
            a.staff_id,
            {"on_date": self.today.isoformat(), "channels": sent},
            "the evening note",
        )
        return bool(sent)

    def log(self, table: str, staff: Any, after: dict, why: str) -> None:
        self.conn.execute(
            "insert into change_log (tenant_id, table_name, row_id, op, after, origin, reason)"
            " values (%s, %s, %s, 'sent', %s, 'engine', %s)",
            (self.tenant, table, str(staff), json.dumps(after), why),
        )
        if self.commit:
            self.conn.commit()

    def asker(self, a: nudges.Action, t: evening.Asked) -> None:
        """Tell who asked for a task that it is done or late, once: the step is recorded either way. A late task also gets its
        chat's system line (a done one has it from the door)."""
        late = a.kind == "asker_late"
        key = "work_task_late" if late else "work_task_done"
        if "push" in a.via:
            title, body = self.template(
                key, {"title": t.title, "due": t.due_on.strftime("%d %b") if t.due_on else ""}
            )
            self.push(
                a.staff_id,
                {"title": title, "body": body, "url": f"/work/tasks/{t.id}", "tag": f"work-{key}-{t.id}"},
            )
        if late:
            self.conn.execute("select public.task_late_line(%s)", (t.id,))
        step = {"asker_late" if late else "asker_done": self.now.isoformat()}
        self.conn.execute(
            "update task set alerted = alerted || %s::jsonb where tenant_id = %s and id = %s",
            (json.dumps(step), self.tenant, t.id),
        )
        if self.commit:
            self.conn.commit()


def guard(conn: db.Conn, commit: bool, step: Any) -> None:
    """One part's failure never stops the rest (said on the log by kind only)."""
    try:
        step()
    except Exception as no:
        if not commit:
            raise
        conn.rollback()
        log.warning("a Work nudge failed (%s)", type(no).__name__)


def evenings(r: Telling) -> dict[Any, evening.Evening]:
    """Each person's next school day for the evening note, asked of the database only when it is the hour, for the people Work is
    open to who have a device and were not told today."""
    conn, tenant = r.conn, r.tenant
    sent_rows = conn.execute(
        "select row_id from change_log where tenant_id = %s and table_name = %s and op = 'sent' and after ->> 'on_date' = %s",
        (tenant, EVENING_TABLE, r.today.isoformat()),
    ).fetchall()
    sent = {x["row_id"] for x in sent_rows}
    out: dict[Any, evening.Evening] = {}
    tomorrow = r.today + dt.timedelta(days=1)
    for who in eligible(conn, tenant, r.today) & set(r.devices):
        if str(who) in sent:
            continue
        got = conn.execute(
            "select kind, title, at_time, n from public.on_me_for(%s, %s, %s, %s) where bucket = 'tomorrow'",
            (who, tenant, r.today, ["task", "lesson", "cover", "duty"]),
        ).fetchall()
        out[who] = evening.Evening(
            tomorrow,
            lessons=sum(1 for x in got if x["kind"] == "lesson"),
            covers=tuple(x["title"] for x in got if x["kind"] == "cover"),
            duties=tuple((x["title"], x["at_time"]) for x in got if x["kind"] == "duty"),
            tasks=sum(1 for x in got if x["kind"] == "task"),
        )
    return out


def run_evening(r: Telling, notes: nudges.Notes, done: dict[str, int]) -> None:
    """The evening note, the evening before a school day (the day after today is one), once a person a day."""
    if not evening.evening_open(notes, r.now, r.zone) or not is_school_day(
        r.conn, r.tenant, r.today + dt.timedelta(days=1)
    ):
        return
    plan = evening.plan_evening(
        evenings(r),
        eligible(r.conn, r.tenant, r.today),
        set(r.devices),
        notes,
        r.now,
        r.zone,
        set(),
    )
    for a in plan:
        if r.evening_note(a):
            done["evening"] += 1


def run_asker(r: Telling, notes: nudges.Notes, done: dict[str, int]) -> None:
    """Tell whoever asked for a task when someone else has done it, or it has gone late."""
    rows = r.conn.execute(
        "select id, title, asked_by as asker_id, owner_id, state, due_on, done_by, alerted from task"
        " where tenant_id = %s and asked_by is not null and owner_id is distinct from asked_by"
        " and ((state = 'done' and done_at > %s and not alerted ? 'asker_done')"
        "      or (state <> 'done' and owner_id is not null and due_on < %s and due_on >= %s and not alerted ? 'asker_late'))",
        (r.tenant, r.now - dt.timedelta(days=2), r.today, r.today - dt.timedelta(days=LATE_WINDOW_DAYS)),
    ).fetchall()
    if not rows:
        return
    asked = {x["id"]: evening.Asked(**x) for x in rows}
    local = r.now.astimezone(ZoneInfo(r.zone))
    for a in evening.plan_asker(
        asked.values(),
        eligible(r.conn, r.tenant, r.today),
        set(r.devices),
        notes,
        r.today,
        is_school_day(r.conn, r.tenant, r.today),
        local.time(),
    ):
        r.asker(a, asked[a.task_ids[0]])
        done[a.kind] += 1
