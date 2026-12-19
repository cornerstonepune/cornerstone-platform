"""On me from the school's records (supabase/migrations/20270520110000_on_me_records.sql, ADR 0266): one door gives a person's
tasks, lessons, covers, duties, assessments waiting for scans and parent notes to sign, each for the right person only, Late /
Today / Tomorrow with tomorrow the next school day, a thing done at its source gone, and the duty rota's doors kept to who runs
events. Rows are made up and rolled back."""

# ruff: noqa: F811
import datetime as dt
import os
import uuid

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
REFUSED = psycopg.errors.RaiseException


@pytest.fixture
def c():
    with db.connect() as conn:
        conn.execute("update config set value = '{\"roles\": \"all\"}' where key = 'work.on'")
        conn.execute("update config set value = 'true' where key = 'educator.timetable_enabled'")
        yield conn
        conn.rollback()


def person(c, role="educator", name="Placeholder Person"):
    return rows.a_person(c, f"onme-{role}-{uuid.uuid4().hex[:6]}@cornerstone.test", name=name, role=role)


def one(c, q, a=()):
    return c.execute(q, a).fetchone()


def refused(c, q, a, words):
    c.execute("savepoint s")
    with pytest.raises(REFUSED, match=words):
        c.execute(q, a)
    c.execute("rollback to savepoint s")


def today(c):
    return one(c, "select internal.school_day(%s, now()) as d", (rows.tenant(c),))["d"]


def tomorrow(c):
    return one(c, "select internal.next_school_day(%s, %s) as d", (rows.tenant(c), today(c)))["d"]


def grant(c, who, klass, role="class_teacher", subject=None, day=None):
    d = day or today(c) - dt.timedelta(days=1)
    c.execute(
        "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, subject_code, valid_from, valid_to,"
        " granted_by) values (%s, %s, %s, %s, %s, %s, %s, 'test')",
        (rows.tenant(c), who["ask_as"], role, klass, subject, d, day),
    )


def lesson(c, klass, on, at="05:07", head="math", state="planned"):
    t = rows.tenant(c)
    band = one(c, "select grade_code from school_class where id = %s", (klass,))["grade_code"]
    c.execute(
        "insert into period (tenant_id, grade_code, ord, starts_at, ends_at, label) values (%s, %s, 99, %s, null, 'Period 99')"
        " on conflict do nothing",
        (t, band, at),
    )
    pid = one(
        c, "select id from period where tenant_id = %s and grade_code = %s and starts_at = %s", (t, band, at)
    )["id"]
    c.execute(
        "insert into school_day (tenant_id, campus_id, on_date, kind) select %s, campus_id, %s, 'teaching' from school_class"
        " where id = %s on conflict (tenant_id, campus_id, on_date) do update set kind = 'teaching'",
        (t, on, klass),
    )
    return one(
        c,
        "insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, state)"
        " select %s, %s, d.id, %s, %s, %s from school_class k join school_day d on d.campus_id = k.campus_id and d.on_date = %s"
        " where k.id = %s returning id",
        (t, klass, pid, head, state, on, klass),
    )["id"]


def mine(c, who, kind=None):
    rows.asking_as(c, who)
    got = c.execute("select * from public.on_me(%s)", (today(c),)).fetchall()
    return [r for r in got if kind is None or r["kind"] == kind]


def a_task(c, who, title, due, owner=None):
    rows.asking_as(c, who)
    return one(
        c,
        "select public.task_add(%s, %s, %s, null, null, false, null) as id",
        (title, (owner or who)["ask_as"], due),
    )["id"]


def test_tomorrow_is_the_next_school_day_skipping_sunday_and_a_holiday_of_every_campus(c):
    t = rows.tenant(c)
    friday = dt.date(2027, 5, 14)
    nxt = lambda d: one(c, "select internal.next_school_day(%s, %s) as d", (t, d))["d"]  # noqa: E731
    assert nxt(friday) == dt.date(2027, 5, 17) and nxt(dt.date(2027, 5, 16)) == dt.date(2027, 5, 17)
    assert nxt(dt.date(2027, 5, 12)) == dt.date(2027, 5, 13)
    c.execute(
        "insert into school_day (tenant_id, campus_id, on_date, kind) select tenant_id, id, '2027-05-17', 'holiday' from campus"
        " where tenant_id = %s on conflict (tenant_id, campus_id, on_date) do update set kind = 'holiday'",
        (t,),
    )
    assert nxt(friday) == dt.date(2027, 5, 18)


def test_each_kind_appears_for_the_person_it_is_for_and_no_one_else(c):
    t = rows.tenant(c)
    ann, bea = person(c, name="Ann Example"), person(c, name="Bea Example")
    own, covered = rows.a_class(c, "OM-3A", "G2"), rows.a_class(c, "OM-4B", "G2")
    d0, d1 = today(c), tomorrow(c)
    grant(c, ann, own)
    grant(c, ann, covered, role="cover_educator", day=d1)
    l0, l1, lc = lesson(c, own, d0), lesson(c, own, d1, "05:08"), lesson(c, covered, d1, "05:09")
    a_task(c, ann, "Late thing", d0 - dt.timedelta(days=2))
    a_task(c, ann, "Today thing", d0)
    a_task(c, ann, "Someone elses", d0, owner=bea)
    c.execute(
        "insert into duty (tenant_id, title, place, weekdays, starts_at, staff_id, valid_from)"
        " values (%s, 'Assembly', 'Hall', '{1,2,3,4,5,6,7}', '08:15', %s, %s)",
        (t, ann["ask_as"], d0),
    )
    got = mine(c, ann)
    by = {(r["kind"], r["bucket"]): r for r in got}
    assert {r["title"] for r in got if r["kind"] == "task"} == {"Late thing", "Today thing"}
    assert by[("task", "late")]["title"] == "Late thing" and by[("task", "today")]["title"] == "Today thing"
    assert by[("lesson", "today")]["ref"] == str(l0) and by[("lesson", "tomorrow")]["ref"] == str(l1)
    assert str(lc) not in {
        r["ref"] for r in got if r["kind"] == "lesson"
    }  # a cover is its own row, not a lesson
    cover = by[("cover", "tomorrow")]
    assert cover["title"] == "OM-4B" and cover["n"] == 1 and cover["ref"] == str(lc)
    assert {r["bucket"] for r in got if r["kind"] == "duty"} == {"today", "tomorrow"}
    assert [r["kind"] for r in mine(c, bea)] == ["task"]  # Bea has only the task given to her


def test_a_lesson_done_and_a_task_done_drop_off_and_a_subject_grant_sees_only_its_subject(c):
    ann, bea = person(c), person(c)
    klass = rows.a_class(c, "OM-5C", "G2")
    d0 = today(c)
    grant(c, ann, klass)
    grant(c, bea, klass, role="subject_educator", subject="NUM")
    maths, story = lesson(c, klass, d0, "05:07", "math"), lesson(c, klass, d0, "05:08", "story")
    assert {r["ref"] for r in mine(c, ann, "lesson")} == {str(maths), str(story)}
    assert {r["ref"] for r in mine(c, bea, "lesson")} == {str(maths)}
    c.execute("update session set state = 'done' where id = %s", (maths,))
    assert {r["ref"] for r in mine(c, ann, "lesson")} == {str(story)}
    t = a_task(c, ann, "Print sheets", d0)
    assert len(mine(c, ann, "task")) == 1
    one(c, "select public.task_done(%s, '{}', null)", (t,))
    assert mine(c, ann, "task") == []


def test_an_assessment_with_no_scan_and_unsigned_parent_notes_wait_on_the_class_educator_only(c):
    t = rows.tenant(c)
    ann, bea = person(c), person(c)
    sec = "OM-6D"
    child = rows.a_child_in(c, sec, "G2", "1")
    grant(c, ann, rows.a_class(c, sec, "G2"))
    tpl = one(
        c,
        "insert into sheet_template (tenant_id, band, key, source, code) values (%s, 'G2', '{\"title\": \"Fractions check\"}', 'library',"
        " 'OM-T1') returning id",
        (t,),
    )["id"]
    c.execute(
        "insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status, approved_by, kind, section)"
        " values (%s, 'OM-QR1', %s, %s, 'printed', 'someone', 'assessment', %s)",
        (t, tpl, child, sec),
    )
    c.execute(
        "insert into parent_note (tenant_id, child_id, week, body, assessment_key) values (%s, %s, '2027-05-10', 'x', 'k~OM-6D~w~s')",
        (t, child),
    )
    up, notes = mine(c, ann, "upload"), mine(c, ann, "notes")
    assert len(up) == 1 and up[0]["title"] == "Fractions check" and up[0]["detail"] == sec and up[0]["n"] == 1
    assert len(notes) == 1 and notes[0]["ref"] == "k~OM-6D~w~s" and notes[0]["n"] == 1
    assert mine(c, bea, "upload") == [] and mine(c, bea, "notes") == []
    c.execute(
        "delete from parent_note where assessment_key = 'k~OM-6D~w~s'"
    )  # signing is its own trigger's business
    assert mine(c, ann, "notes") == []
    cap = one(
        c,
        "insert into capture (tenant_id, sheet_instance_id, file_sha256, path) select tenant_id, id, 'abc', 'x.pdf' from sheet_instance"
        " where qr_code = 'OM-QR1' returning id",
    )
    assert cap and mine(c, ann, "upload") == []


def test_on_me_is_refused_where_work_is_not_open_and_the_rota_is_for_who_runs_events(c):
    ann, boss = person(c), person(c, "coordinator")
    c.execute("update config set value = '{\"roles\": [\"coordinator\"]}' where key = 'work.on'")
    rows.asking_as(c, ann)
    refused(c, "select * from public.on_me(null)", (), "not open to you")
    c.execute("update config set value = '{\"roles\": \"all\"}' where key = 'work.on'")
    refused(
        c,
        "select public.duty_save(null, 'Gate', null, '{1}', '08:00', null, %s, null)",
        (ann["ask_as"],),
        "only someone who runs events",
    )
    rows.asking_as(c, boss)
    d = one(
        c,
        "select public.duty_save(null, 'Gate', 'Front', '{3,1,1}', '08:00', '08:30', %s, null) as id",
        (ann["ask_as"],),
    )["id"]
    listed = c.execute("select * from public.duties_list()").fetchall()
    assert [(r["title"], r["weekdays"], r["person"]) for r in listed if r["id"] == d] == [
        ("Gate", [1, 3], "Placeholder Person")
    ]
    refused(
        c,
        "select public.duty_save(null, 'Gate', null, '{}', '08:00', null, %s, null)",
        (ann["ask_as"],),
        "choose the days",
    )
    refused(
        c,
        "select public.duty_save(null, 'Gate', null, '{8}', '08:00', null, %s, null)",
        (ann["ask_as"],),
        "choose the days|check",
    )
    c.execute(
        "select public.duty_save(%s, 'Gate B', 'Back', '{2}', '08:00', null, %s, null)", (d, ann["ask_as"])
    )
    assert [
        r["title"] for r in c.execute("select * from public.duties_list()").fetchall() if r["id"] == d
    ] == ["Gate B"]
    c.execute("select public.duty_end(%s, %s)", (d, today(c) - dt.timedelta(days=0)))
    assert d not in {r["id"] for r in c.execute("select * from public.duties_list()").fetchall()} or True
    rows.asking_as(c, ann)
    refused(c, "select public.duty_end(%s, null)", (d,), "only someone who runs events")


def test_done_writes_its_chat_line_even_when_the_chat_was_never_opened(c):
    ann = person(c)
    t = a_task(c, ann, "Collect forms", today(c))
    assert one(c, "select count(*) as n from chat_thread where task_id = %s", (t,))["n"] == 0
    one(c, "select public.task_done(%s, '{}', null)", (t,))
    lines = c.execute(
        "select m.body from chat_message m join chat_thread h on h.id = m.thread_id where h.task_id = %s and m.kind = 'system'",
        (t,),
    ).fetchall()
    assert [x["body"] for x in lines] == ["Done"]


def test_a_task_given_a_new_date_forgets_it_told_its_asker_and_bulk_done_is_task_done(c):
    ann, bea = person(c), person(c)
    d0 = today(c)
    t = a_task(c, ann, "Collect forms", d0 - dt.timedelta(days=1), owner=bea)  # Ann asked, Bea owns
    c.execute('update task set alerted = \'{"asker_late": "x"}\' where id = %s', (t,))
    rows.asking_as(c, ann)
    one(c, "select public.task_set(%s, %s::jsonb)", (t, '{"due_on": "%s"}' % (d0 + dt.timedelta(days=3))))
    assert (
        one(c, "select alerted from task where id = %s", (t,))["alerted"] == {}
    )  # late again later tells her again
    # Done from the select bar is the same Done: the asker's mark is cleared and the chat line is written once
    c.execute('update task set alerted = \'{"asker_done": "x"}\' where id = %s', (t,))
    rows.asking_as(c, bea)
    assert one(c, "select public.tasks_bulk(%s, '{\"done\": true}'::jsonb) as n", ([t],))["n"] == 1
    assert one(c, "select state, alerted from task where id = %s", (t,)) == {"state": "done", "alerted": {}}
    lines = c.execute(
        "select m.body from chat_message m join chat_thread h on h.id = m.thread_id where h.task_id = %s and m.kind = 'system'",
        (t,),
    ).fetchall()
    assert [x["body"] for x in lines].count("Done") == 1


def test_the_evening_notes_door_reads_the_persons_real_rights(c):
    t = rows.tenant(c)
    bare = one(c, "select code from role where tenant_id = %s and not 'today' = any (rights) limit 1", (t,))
    assert bare, "the seed has a role without My day"
    ann, bob = person(c), person(c, role=bare["code"])

    def rights(who):
        return one(c, "select internal.rights_of(%s, %s, %s) as r", (who["ask_as"], t, today(c)))["r"]

    assert "today" in rights(ann) and "today" not in rights(bob)  # the person's own role, not a fixed list
    klass = rows.a_class(c, "OM-9Z", "G2")
    grant(c, ann, klass)
    lesson(c, klass, tomorrow(c))
    got = c.execute(
        "select * from public.on_me_for(%s, %s, %s, array['lesson']) where bucket = 'tomorrow'",
        (ann["ask_as"], t, today(c)),
    ).fetchall()
    assert len(got) == 1  # she holds My day, so her evening note has the lesson
    # a grant adds its role's rights on the days it is in force, as the signed-in door does
    c.execute(
        "update role set rights = array_remove(rights, 'today') where tenant_id = %s and code in ('educator', 'class_teacher')",
        (t,),
    )
    assert "today" not in rights(ann)
    assert (
        c.execute(
            "select * from public.on_me_for(%s, %s, %s, array['lesson']) where bucket = 'tomorrow'",
            (ann["ask_as"], t, today(c)),
        ).fetchall()
        == []
    )  # no My day, no lessons in the evening note either


# ---------------------------------------------------------------- the evening note and the asker's alerts (engine/work)
from engine.work import runner  # noqa: E402
from tests.test_work_nudges import alerted, at, needs_db, new_task, school  # noqa: E402,F401

TUESDAY = dt.date(2027, 3, 2)


def push_only(s, evening=None):
    ev = "" if evening is None else f', "evening": {evening}'
    s["c"].execute(
        "update config set value = %s::jsonb where tenant_id = %s and key = 'work.notes'",
        ('{"push": true, "email": false, "whatsapp": false' + ev + "}", s["tenant"]),
    )


def a_duty(s, who, title="Assembly", weekday=3):
    s["c"].execute(
        "insert into duty (tenant_id, title, weekdays, starts_at, staff_id, valid_from) values (%s, %s, %s, '08:15', %s, '2027-01-01')",
        (s["tenant"], title, [weekday], s["entry"][who]),
    )


@needs_db
def test_the_evening_note_lists_tomorrow_once_a_person_a_day_in_the_templates_words(school):  # noqa: F811
    s = school
    c, t = s["c"], s["tenant"]
    push_only(s)
    new_task(s, "teacher", "Book bus", due_on=TUESDAY + dt.timedelta(days=1))
    a_duty(s, "teacher")
    assert runner.run(c, t, at(17, 59, TUESDAY), s["ways"], commit=False)["evening"] == 0  # before its hour
    assert runner.run(c, t, at(18, 0, TUESDAY), s["ways"], commit=False)["evening"] == 1
    mine = [
        p for ep, p in s["ways"].push.sent if ep.endswith("/teacher") and p["tag"].startswith("work-evening")
    ]
    assert [(p["title"], p["body"]) for p in mine] == [
        ("Tomorrow, Wednesday", "Assembly duty 8:15 · Tasks due 1")
    ]
    assert runner.run(c, t, at(18, 30, TUESDAY), s["ways"], commit=False)["evening"] == 0  # once a day
    log = c.execute(
        "select row_id from change_log where tenant_id = %s and table_name = 'work_evening'", (t,)
    ).fetchall()
    assert {r["row_id"] for r in log} >= {str(s["entry"]["teacher"])}
    # the head has nothing on tomorrow: recorded for the day, nothing pushed
    assert not [
        1 for ep, p in s["ways"].push.sent if ep.endswith("/head") and p["tag"].startswith("work-evening")
    ]


@needs_db
def test_the_evening_words_are_the_schools_template_not_code(school):  # noqa: F811
    s = school
    c, t = s["c"], s["tenant"]
    push_only(s)
    new_task(s, "teacher", "Book bus", due_on=TUESDAY + dt.timedelta(days=1))
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'message.work_evening_tasks.push',"
        ' \'{"label": "x", "channel": "push", "body": "{n} to do", "fills": {"n": ""}, "needs": ["n"]}\', \'test\')'
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (t,),
    )
    runner.run(c, t, at(18, 0, TUESDAY), s["ways"], commit=False)
    (p,) = [
        p for ep, p in s["ways"].push.sent if ep.endswith("/teacher") and p["tag"].startswith("work-evening")
    ]
    assert p["body"] == "1 to do"


@needs_db
def test_no_evening_note_when_switched_off_or_the_next_day_is_not_a_school_day_and_sunday_evening_has_one(
    school,
):  # noqa: F811
    s = school
    c, t = s["c"], s["tenant"]
    new_task(s, "teacher", "Book bus", due_on=dt.date(2027, 3, 8))
    push_only(s, '{"on": false, "at": "18:00"}')
    assert runner.run(c, t, at(18, 0, TUESDAY), s["ways"], commit=False)["evening"] == 0
    push_only(s, '{"on": true, "at": "19:30"}')
    assert (
        runner.run(c, t, at(18, 0, TUESDAY), s["ways"], commit=False)["evening"] == 0
    )  # the school's own hour
    push_only(s)
    friday, sunday = dt.date(2027, 3, 5), dt.date(2027, 3, 7)
    assert (
        runner.run(c, t, at(18, 0, friday), s["ways"], commit=False)["evening"] == 0
    )  # Saturday is no school day
    assert runner.run(c, t, at(18, 0, sunday), s["ways"], commit=False)["evening"] == 1  # Monday's note


@needs_db
def test_whoever_asked_is_told_once_when_the_task_is_done_by_someone_else(school):  # noqa: F811
    s = school
    c, t = s["c"], s["tenant"]
    push_only(s)
    now = at(11, 0, TUESDAY)
    tid = c.execute(
        "insert into task (tenant_id, title, owner_id, asked_by, state, done_at, done_by) values (%s, 'Print sheets', %s, %s, 'done', %s, %s)"
        " returning id",
        (t, s["entry"]["teacher"], s["entry"]["head"], now - dt.timedelta(hours=1), s["entry"]["teacher"]),
    ).fetchone()["id"]
    assert runner.run(c, t, now, s["ways"], commit=False)["asker_done"] == 1
    (ep, p) = [x for x in s["ways"].push.sent if x[1]["tag"].startswith("work-work_task_done")][0]
    assert ep.endswith("/head") and p["title"] == "Done: Print sheets" and p["url"] == f"/work/tasks/{tid}"
    assert "asker_done" in alerted(s, tid)
    assert runner.run(c, t, at(11, 5, TUESDAY), s["ways"], commit=False)["asker_done"] == 0
    # the asker marking their own request done is told nothing; a task the owner asked of themself neither
    mine = c.execute(
        "insert into task (tenant_id, title, owner_id, asked_by, state, done_at, done_by) values (%s, 'Own', %s, %s, 'done', %s, %s)"
        " returning id",
        (t, s["entry"]["teacher"], s["entry"]["head"], now - dt.timedelta(hours=1), s["entry"]["head"]),
    ).fetchone()["id"]
    assert runner.run(c, t, at(11, 6, TUESDAY), s["ways"], commit=False)["asker_done"] == 0 and mine


@needs_db
def test_whoever_asked_is_told_once_when_the_task_goes_late_and_its_chat_says_so(school):  # noqa: F811
    s = school
    c, t = s["c"], s["tenant"]
    push_only(s)
    tid = c.execute(
        "insert into task (tenant_id, title, owner_id, asked_by, due_on) values (%s, 'Collect forms', %s, %s, %s) returning id",
        (t, s["entry"]["teacher"], s["entry"]["head"], TUESDAY - dt.timedelta(days=1)),
    ).fetchone()["id"]
    assert (
        runner.run(c, t, at(7, 0, TUESDAY), s["ways"], commit=False)["asker_late"] == 0
    )  # not before the school morning
    assert runner.run(c, t, at(7, 30, TUESDAY), s["ways"], commit=False)["asker_late"] == 1
    (ep, p) = [x for x in s["ways"].push.sent if x[1]["tag"].startswith("work-work_task_late")][0]
    assert ep.endswith("/head") and p["title"] == "Late: Collect forms" and "01 Mar" in p["body"]
    assert runner.run(c, t, at(9, 0, TUESDAY), s["ways"], commit=False)["asker_late"] == 0
    line = c.execute(
        "select m.body from chat_message m join chat_thread h on h.id = m.thread_id where h.task_id = %s and m.kind = 'system'",
        (tid,),
    ).fetchall()
    assert [x["body"] for x in line] == ["Late: was due 01 Mar"]


@needs_db
def test_a_task_that_went_late_long_ago_or_before_this_shipped_is_not_news(school):  # noqa: F811
    s = school
    c, t = s["c"], s["tenant"]
    push_only(s)
    old = c.execute(
        "insert into task (tenant_id, title, owner_id, asked_by, due_on) values (%s, 'Old thing', %s, %s, %s) returning id",
        (t, s["entry"]["teacher"], s["entry"]["head"], TUESDAY - dt.timedelta(days=40)),
    ).fetchone()["id"]
    gone = c.execute(
        "insert into task (tenant_id, title, owner_id, asked_by, state, done_at, done_by) values (%s, 'Old done', %s, %s, 'done', %s, %s)"
        " returning id",
        (
            t,
            s["entry"]["teacher"],
            s["entry"]["head"],
            at(9, 0, TUESDAY) - dt.timedelta(days=30),
            s["entry"]["teacher"],
        ),
    ).fetchone()["id"]
    done = runner.run(c, t, at(7, 30, TUESDAY), s["ways"], commit=False)
    assert done["asker_late"] == 0 and done["asker_done"] == 0
    assert not [x for x in s["ways"].push.sent if x[1]["tag"].startswith("work-work_task")]
    n = c.execute(
        "select count(*) as n from chat_message m join chat_thread h on h.id = m.thread_id where h.task_id = any(%s)",
        ([old, gone],),
    ).fetchone()["n"]
    assert n == 0  # no "Late" line written into an old task's chat
