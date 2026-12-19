"""Work nudges, the runner the ticker calls (ADR 0260 item 8). It reads the rows, asks `nudges.plan` what is due, sends
through `sending.py` and records each step the moment it is done (a crash never sends one twice):

- an urgent or late task's steps in `task.alerted` (the engine may update only that column);
- the morning note, a `change_log` row per person per day (table_name "work_note");
- the chat watermark, a `change_log` row (table_name "work_chat_push"), moved before the pushes go.

The ways are the config row `work.notes` (WhatsApp and email start off), the words `work.notes.words`. The school's day is
read from the settings the desk's clock reads (`tickets.school_hours`, the days every campus is shut): this folder stands on
core and the adapters it is handed only.
"""

import datetime as dt
import json
import logging
from collections import defaultdict
from collections.abc import Mapping
from typing import Any
from zoneinfo import ZoneInfo

from engine.core import db, settings
from engine.work import nudges, sending
from engine.work.sending import Ways

log = logging.getLogger("engine.work")
NOTE_TABLE = "work_note"
CHAT_TABLE = "work_chat_push"
HOURS = {
    "start": "08:00",
    "end": "18:00",
    "weekdays": [1, 2, 3, 4, 5],
}  # the desk's default when the school set none


def devices_of(conn: db.Conn, tenant: db.Id) -> dict[Any, list[dict]]:
    out: dict[Any, list[dict]] = defaultdict(list)
    sql = "select staff_id, endpoint, p256dh, auth from staff_push where tenant_id = %s order by created_at"
    for r in conn.execute(sql, (tenant,)).fetchall():
        out[r["staff_id"]].append(r)
    return out


def zone_of(conn: db.Conn, tenant: db.Id) -> str:
    here = settings.config(conn, "school.time_zone", None, tenant)
    if not isinstance(here, str) or not here:
        raise settings.MissingSetting("this database has no school.time_zone setting")
    return here


def eligible(conn: db.Conn, tenant: db.Id, today: dt.date) -> set[Any]:
    """The active staff Work is open to: every one while `work.on` names no roles, else those holding a named role (their
    own, or a grant in force today)."""
    on = settings.config(conn, "work.on", None, tenant)
    roles = on.get("roles") if isinstance(on, dict) else "all"
    if roles is None or roles == "all":
        rows = conn.execute("select id from staff where tenant_id = %s and active", (tenant,)).fetchall()
    else:
        rows = conn.execute(
            "select s.id from staff s where s.tenant_id = %s and s.active and (s.role_code = any(%s) or exists"
            " (select from staff_role_grant g where g.staff_id = s.id and g.role_code = any(%s) and g.valid_from <= %s"
            " and (g.valid_to is null or g.valid_to > %s)))",
            (tenant, list(roles), list(roles), today, today),
        ).fetchall()
    return {r["id"] for r in rows}


def is_school_day(conn: db.Conn, tenant: db.Id, day: dt.date) -> bool:
    """One of the school's weekdays (`tickets.school_hours`) and not a day every campus is shut."""
    hours = {**HOURS, **(settings.config(conn, "tickets.school_hours", None, tenant) or {})}
    if day.isoweekday() not in {int(d) for d in hours["weekdays"]}:
        return False
    shut = conn.execute(
        "select count(*) as n from (select on_date from school_day where tenant_id = %s and kind = 'holiday'"
        " and on_date = %s group by on_date having count(*) = (select count(*) from campus where tenant_id = %s)) x",
        (tenant, day, tenant),
    ).fetchone()
    return not (shut and shut["n"])


def contacts_of(conn: db.Conn, tenant: db.Id) -> nudges.Contacts:
    """Their emails and confirmed numbers, read through the engine's one door, and only when asked."""

    def get() -> dict[Any, nudges.Contact]:
        rows = conn.execute(
            "select staff_id, email, phone, phone_ok from pii.work_note_contacts(%s)", (tenant,)
        )
        return {r["staff_id"]: nudges.Contact(r["email"], r["phone"], r["phone_ok"]) for r in rows.fetchall()}

    return get


def record(
    conn: db.Conn, tenant: db.Id, task: Any, owner: Any, step: Mapping[str, Any], commit: bool
) -> None:
    """A step into `task.alerted`, unless the task was given to someone else meanwhile (the doors empty `alerted`: a stale
    step must not hide the new owner's alert)."""
    conn.execute(
        "update task set alerted = alerted || %s::jsonb where tenant_id = %s and id = %s and owner_id = %s",
        (json.dumps(step), tenant, task, owner),
    )
    if commit:
        conn.commit()


class Run:
    """One minute's state: what the rows say, the words, and where things go."""

    def __init__(self, conn: db.Conn, tenant: db.Id, now: dt.datetime, ways: Ways, commit: bool):
        self.conn, self.tenant, self.now, self.ways, self.commit = conn, tenant, now, ways, commit
        self.zone = zone_of(conn, tenant)
        self.today = now.astimezone(ZoneInfo(self.zone)).date()
        self.words = settings.config(conn, "work.notes.words", {}, tenant) or {}
        self.devices = devices_of(conn, tenant)
        self.contacts = contacts_of(conn, tenant)
        self.tasks: dict[Any, nudges.Task] = {}
        self.link = f"{ways.site}/my-day?show=onme" if ways.site else ""

    def push(self, staff: Any, body: dict) -> int:
        return sending.send_push(self.conn, self.tenant, self.ways, staff, self.devices, body)

    def urgent_push(self, a: nudges.Action) -> None:
        t = self.tasks[a.task_ids[0]]
        if "push" in a.via:
            spec = self.words.get("urgent", {})
            self.push(
                a.staff_id,
                {
                    "title": spec.get("push_title", "Urgent task"),
                    "body": nudges.fill(spec.get("push_body", "{title}"), {"title": t.title}),
                    "url": f"/work/tasks/{t.id}",
                    "tag": f"work-task-{t.id}",
                },
            )
        record(self.conn, self.tenant, t.id, a.staff_id, {"push": self.now.isoformat()}, self.commit)

    def urgent_fallback(self, a: nudges.Action) -> None:
        t = self.tasks[a.task_ids[0]]
        spec = self.words.get("urgent", {})
        values = {"title": t.title, "link": f"{self.ways.site}/work/tasks/{t.id}" if self.ways.site else ""}
        c = self.contacts().get(a.staff_id) if a.via else None
        ok = False
        if c and a.via == ("whatsapp",):
            ok = sending.send_whatsapp(self.ways, c.phone, spec, values)
        elif c and a.via == ("email",) and c.email:
            subject = nudges.fill(spec.get("email_subject", "Urgent task: {title}"), values)
            ok = sending.send_mail(
                self.ways, c.email, subject, nudges.fill(spec.get("email_body", "{title}"), values)
            )
        via = (a.via[0] if ok else "failed") if a.via else "none"
        record(
            self.conn,
            self.tenant,
            t.id,
            a.staff_id,
            {"fallback": self.now.isoformat(), "fallback_via": via},
            self.commit,
        )

    def late_push(self, a: nudges.Action) -> None:
        if "push" in a.via:
            titles = [self.tasks[i].title for i in a.task_ids]
            spec = self.words.get("late", {})
            title = spec.get(
                "push_title_one" if len(titles) == 1 else "push_title_many", "{n} tasks are late"
            )
            self.push(
                a.staff_id,
                {
                    "title": nudges.fill(title, {"n": len(titles)}),
                    "body": nudges.fill(
                        spec.get("push_body", "{titles}"), {"titles": " · ".join(titles[: nudges.TOP])}
                    ),
                    "url": "/my-day?show=onme",
                    "tag": f"work-late-{self.today.isoformat()}",
                },
            )
        for i in a.task_ids:
            record(self.conn, self.tenant, i, a.staff_id, {"late": self.now.isoformat()}, self.commit)

    def morning(self, a: nudges.Action) -> bool:
        """The note by every way planned → whether any took it; if none did, nothing is recorded and the next minute tries
        again until the morning is over."""
        assert a.morning is not None
        spec = self.words.get("morning", {})
        values = nudges.morning_values(a.morning, self.link)
        sent: list[str] = []
        if "push" in a.via and self.push(
            a.staff_id,
            {
                "title": nudges.fill(spec.get("push_title", "Your day"), values),
                "body": nudges.fill(spec.get("push_body", "{titles}"), values),
                "url": "/my-day?show=onme",
                "tag": f"work-morning-{self.today.isoformat()}",
            },
        ):
            sent.append("push")
        c = self.contacts().get(a.staff_id) if ("whatsapp" in a.via or "email" in a.via) else None
        if c and "whatsapp" in a.via and sending.send_whatsapp(self.ways, c.phone, spec, values):
            sent.append("whatsapp")
        if c and c.email and "email" in a.via:
            bullets = nudges.morning_values(a.morning, self.link, bullets=True)
            subject = nudges.fill(spec.get("email_subject", "Your day at school"), values)
            if sending.send_mail(
                self.ways, c.email, subject, nudges.fill(spec.get("email_body", "{titles} {link}"), bullets)
            ):
                sent.append("email")
        if sent:
            after = json.dumps({"on_date": self.today.isoformat(), "channels": sent})
            self.conn.execute(
                "insert into change_log (tenant_id, table_name, row_id, op, after, origin, reason)"
                " values (%s, %s, %s, 'sent', %s, 'engine', 'the morning note')",
                (self.tenant, NOTE_TABLE, str(a.staff_id), after),
            )
            if self.commit:
                self.conn.commit()
        return bool(sent)

    def do(self, a: nudges.Action, done: dict[str, int]) -> None:
        if a.kind == "urgent_push":
            self.urgent_push(a)
            done["urgent_push"] += 1
        elif a.kind == "urgent_fallback":
            self.urgent_fallback(a)
            done["fallback"] += 1
        elif a.kind == "late_push":
            self.late_push(a)
            done["late"] += 1
        elif a.kind == "morning" and self.morning(a):
            done["morning"] += 1


def run(conn: db.Conn, tenant: db.Id, now: dt.datetime, ways: Ways, commit: bool = True) -> dict[str, int]:
    """One minute of task nudges → {"urgent_push", "fallback", "late", "morning"}: how many of each were done. One person's
    failure is said on the log by kind and the others go on. `commit`: False only in a test's rolled-back transaction."""
    done = {"urgent_push": 0, "fallback": 0, "late": 0, "morning": 0}
    notes = nudges.Notes.of(settings.config(conn, "work.notes", None, tenant))
    rows = conn.execute(
        "select id, title, owner_id, urgent, due_on, state, seen_at, alerted from task"
        " where tenant_id = %s and state <> 'done' and owner_id is not null",
        (tenant,),
    ).fetchall()
    if not rows:
        return done
    r = Run(conn, tenant, now, ways, commit)
    r.tasks = {x["id"]: nudges.Task(**x) for x in rows}
    note_log = conn.execute(
        "select row_id from change_log where tenant_id = %s and table_name = %s and op = 'sent'"
        " and after ->> 'on_date' = %s",
        (tenant, NOTE_TABLE, r.today.isoformat()),
    ).fetchall()
    sent_today = {x["row_id"] for x in note_log}
    todo = nudges.plan(
        tasks=list(r.tasks.values()),
        eligible=eligible(conn, tenant, r.today),
        pushable=set(r.devices),
        notes=notes,
        now=now,
        zone=r.zone,
        school_day=is_school_day(conn, tenant, r.today),
        morning_sent={t.owner_id for t in r.tasks.values() if str(t.owner_id) in sent_today},
        contacts=r.contacts,
    )
    for a in todo:
        try:
            r.do(a, done)
        except Exception as no:
            if not commit:
                raise
            conn.rollback()
            log.warning("a Work nudge failed (%s: %s)", a.kind, type(no).__name__)
    return done


def run_chat(conn: db.Conn, tenant: db.Id, now: dt.datetime, ways: Ways, commit: bool = True) -> int:
    """Pushes the chat messages written since the last run → how many pushes were sent. The first run only sets the
    watermark (a school's whole history is not news). The watermark moves before the pushes go, so a crash loses a nudge
    and never doubles one."""
    mark = conn.execute(
        "select after ->> 'upto' as upto from change_log where tenant_id = %s and table_name = %s and row_id = 'mark'"
        " order by at desc limit 1",
        (tenant, CHAT_TABLE),
    ).fetchone()
    cutoff = now - dt.timedelta(seconds=3)  # a message committed a moment late is still seen next time
    if mark is None:
        move_mark(conn, tenant, cutoff, commit)
        return 0
    rows = conn.execute(
        "select id, thread_id, author_id, created_at, mentions, kind, withdrawn_at from chat_message"
        " where tenant_id = %s and created_at > %s and created_at <= %s order by created_at limit 200",
        (tenant, dt.datetime.fromisoformat(mark["upto"]), cutoff),
    ).fetchall()
    if not rows:
        return 0
    move_mark(conn, tenant, rows[-1]["created_at"] if len(rows) == 200 else cutoff, commit)
    msgs = [
        nudges.Message(
            x["id"],
            x["thread_id"],
            x["author_id"],
            x["created_at"],
            tuple(x["mentions"] or ()),
            x["kind"],
            x["withdrawn_at"] is not None,
        )
        for x in rows
    ]
    threads = threads_of(conn, list({m.thread_id for m in msgs}), now)
    devices = devices_of(conn, tenant)
    today = now.astimezone(ZoneInfo(zone_of(conn, tenant))).date()
    spec = (settings.config(conn, "work.notes.words", {}, tenant) or {}).get("chat", {})
    sent = 0
    for n in nudges.plan_chat(msgs, threads, eligible(conn, tenant, today), set(devices)):
        th = threads[n.thread_id]
        if n.mentioned:
            title = spec.get("push_title_mention", "You were mentioned")
        elif th.kind == "room" and th.title:
            title = nudges.fill(spec.get("push_title_room", "New message in {room}"), {"room": th.title})
        else:
            title = spec.get("push_title", "New message")
        body = {
            "title": title,
            "body": spec.get("push_body", "Open Work chat"),
            "url": f"/work/chat?t={n.thread_id}",
        }
        sent += sending.send_push(
            conn, tenant, ways, n.staff_id, devices, {**body, "tag": f"work-chat-{n.thread_id}"}
        )
    return sent


def move_mark(conn: db.Conn, tenant: db.Id, to: dt.datetime, commit: bool) -> None:
    conn.execute(
        "insert into change_log (tenant_id, table_name, row_id, op, after, origin, reason)"
        " values (%s, %s, 'mark', 'mark', %s, 'engine', 'the chat nudges are up to here')",
        (tenant, CHAT_TABLE, json.dumps({"upto": to.isoformat()})),
    )
    if commit:
        conn.commit()


def threads_of(conn: db.Conn, ids: list[Any], now: dt.datetime) -> dict[Any, nudges.Thread]:
    members: dict[Any, list[Any]] = defaultdict(list)
    muted: dict[Any, list[Any]] = defaultdict(list)
    sql = "select thread_id, staff_id, muted_until > %s as muted from chat_member where thread_id = any(%s) and left_at is null"
    for r in conn.execute(sql, (now, ids)).fetchall():
        members[r["thread_id"]].append(r["staff_id"])
        if r["muted"]:
            muted[r["thread_id"]].append(r["staff_id"])
    rows = conn.execute("select id, kind, title from chat_thread where id = any(%s)", (ids,)).fetchall()
    return {
        r["id"]: nudges.Thread(r["id"], r["kind"], r["title"], tuple(members[r["id"]]), tuple(muted[r["id"]]))
        for r in rows
    }
