# ruff: noqa: F811  (a fixture imported from the K2 day tests is the argument of each test)
"""The Work assistant (engine/work/ask.py, ADR 0264; POST /work/ask): each intent reads what it should and only as the person asking,
a child outside the person's classes is refused, no name ever reaches the model or the log, sources come back, an empty read is said
plainly, the model's answer is checked by code, every question is logged with its thumbs, and the pilot switch. The model is a fake
that is handed the same variables the real one would be; the eval (`engine eval work_ask`) is what scores the real one."""

import datetime as dt
import json
import os
import re

import pytest

from engine.core import db
from engine.work import ask
from tests.test_k2_day import call, conn, world  # noqa: F401 — the K2 day tests' fixtures
from tests.test_notes_history_and_coordinator import _coordinator

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

SUNDAY = dt.date(2026, 11, 22)  # the K2 world teaches on Monday 23 November 2026
MONDAY = dt.date(2026, 11, 23)


class Fake:
    """Answers with the facts it was given, as bullets, and keeps everything it was sent."""

    def __init__(self, answer=None, used=None):
        self.sent: list[dict] = []
        self.answer, self.used = answer, used

    def __call__(self, vars_, version=None):
        self.sent.append(dict(vars_))
        lines = re.findall(r"^\[(F\d+)\] (.*)$", vars_["facts"], re.M)
        return {
            "answer": self.answer if self.answer is not None else "\n".join(f"- {t}" for _, t in lines),
            "used": self.used if self.used is not None else [i for i, _ in lines],
        }

    @property
    def payload(self) -> str:
        return json.dumps(self.sent)


@pytest.fixture
def open_school(world, monkeypatch):
    c = world["conn"]
    monkeypatch.setattr(
        c, "commit", lambda: None
    )  # the route commits its flow_run and log rows; the test rolls back
    c.execute("update config set value = '\"all\"' where key in ('work.on', 'work.ask')")
    assert c.execute("select count(*) n from config where key = 'work.ask'").fetchone()["n"] >= 1
    return world


def q(w, text, model=None, today=SUNDAY, who=None, **kw):
    k = w["k"]
    return ask.ask(w["conn"], who or k["staff"], k["email"], text, model or Fake(), today=today, **kw)


def names(w, first, last=None, n="1"):
    k = w["k"]
    w["conn"].execute(
        "update pii.child set first_name = %s, last_name = %s where child_id = %s",
        (first, last or "", k["children"][n]),
    )


def seen(w, n="1", outcome="as_expected"):
    k, c = w["k"], w["conn"]
    c.execute("alter table activity_observation disable trigger activity_observation_clock")
    c.execute(
        "insert into activity_observation (tenant_id, confirmation_id, activity_code, child_id, class_id, outcome, entry_mode,"
        " route, expected_level, observed_at, stored_at, observed_by, confirmed_by)"
        " values (%s, gen_random_uuid(), %s, %s, %s, %s, 'individual', 'form', 2, now(), now(), %s, %s)",
        (k["tenant"], k["activity"], k["children"][n], k["class"], outcome, k["staff"], k["staff"]),
    )
    c.execute("alter table activity_observation enable trigger activity_observation_clock")


@pytest.mark.parametrize(
    "text, intent",
    [
        ("What do I teach tomorrow?", "plan"),
        ("How do I teach this lesson?", "howto"),
        ("How is Anaya doing?", "child"),
        ("What is pending on me?", "pending"),
        ("Where is the instruction for Annual Day?", "instruction"),
        ("What is the capital of France?", "unknown"),
    ],
)
def test_the_five_questions_are_five_intents_and_the_rest_is_not_answered(text, intent):
    assert ask.intent_of(text) == intent


def test_tomorrow_reads_the_lessons_of_the_next_teaching_day_with_a_link_to_each(open_school):
    m = Fake()
    got = q(open_school, "What do I teach tomorrow?", m)
    assert got["intent"] == "plan" and "Monday 23 November 2026" in m.payload
    assert got["sources"] and {s["kind"] for s in got["sources"]} == {"lesson"}
    assert all(s["day"] == "2026-11-23" and s["id"] for s in got["sources"])
    assert "09:40" in got["answer"] and "phonics" in got["answer"]


def test_how_to_teach_reads_the_lessons_activity_in_full(open_school):
    m = Fake()
    got = q(open_school, "How do I teach the math lesson?", m, today=MONDAY)
    assert got["intent"] == "howto" and "The lesson is" in m.payload and "Rubric level 3:" in m.payload
    assert "What it is for:" in m.payload and got["sources"][0]["kind"] == "lesson"


def test_a_day_with_no_lesson_is_said_plainly_and_no_model_is_asked(open_school):
    m = Fake()
    got = q(open_school, "What do I teach today?", m, today=dt.date(2031, 1, 5))
    assert (
        got["answer"] == "I found no lessons of yours for that day." and m.sent == [] and got["sources"] == []
    )


def test_pending_lists_my_open_tasks_only_with_links_and_counts_late_days_in_code(open_school):
    w, c, k = open_school, open_school["conn"], open_school["k"]
    other = c.execute(
        "insert into staff (tenant_id, campus_id) select tenant_id, campus_id from staff where id = %s returning id",
        (k["staff"],),
    ).fetchone()["id"]
    for owner, title, due, state in (
        (k["staff"], "Send the slips", MONDAY - dt.timedelta(days=3), "doing"),
        (k["staff"], "Done already", None, "done"),
        (other, "Someone else's task", None, "todo"),
    ):
        c.execute(
            "insert into task (tenant_id, title, owner_id, due_on, state, done_at) values (%s, %s, %s, %s, %s, case when %s = 'done' then now() end)",
            (k["tenant"], title, owner, due, state, state),
        )
    m = Fake()
    got = q(w, "What is pending on me?", m, today=MONDAY)
    assert "Send the slips" in m.payload and "3 days late" in m.payload
    assert "Done already" not in m.payload and "Someone else" not in m.payload
    assert [s["kind"] for s in got["sources"]] == ["task"]


def test_nothing_pending_says_so(open_school):
    got = q(open_school, "What is pending on me?", Fake())
    assert got["answer"].startswith("Nothing is pending on you")


def test_an_event_and_its_playbook_answer_where_the_instruction_is(open_school):
    c, k = open_school["conn"], open_school["k"]
    pb = c.execute(
        "insert into playbook (tenant_id, name, kind) values (%s, 'Zebra Fete', 'event') returning id",
        (k["tenant"],),
    ).fetchone()["id"]
    c.execute(
        "insert into playbook_step (tenant_id, playbook_id, ord, title, role_code, days_before, instructions, dos)"
        " values (%s, %s, 1, 'Book the tent', 'coordinator', 30, 'Ask the trust office', array['book two dates'])",
        (k["tenant"], pb),
    )
    m = Fake()
    got = q(open_school, "Where is the instruction for the Zebra Fete?", m)
    assert "Book the tent" in m.payload and "30 days before" in m.payload and "book two dates" in m.payload
    assert [s["kind"] for s in got["sources"]] == ["playbook"]
    assert q(open_school, "Where is the instruction for the Unicorn Gala?", Fake())["answer"].startswith(
        "I found no event"
    )


def test_a_child_in_my_class_is_asked_about_as_child_a_and_no_name_reaches_the_model_or_the_log(open_school):
    w, k = open_school, open_school["k"]
    names(w, "Zorbaname", "Quillson")
    seen(w, "1", "below")
    m = Fake()
    got = q(w, "How is Zorbaname Quillson doing?", m)
    assert got["intent"] == "child" and got["people"] == {"Child A": k["children"]["1"]}
    assert "Child A" in m.payload and "orbaname" not in m.payload and "Quillson" not in m.payload
    assert got["sources"][0]["kind"] == "child" and got["sources"][0]["roll"] == "1"
    row = (
        w["conn"]
        .execute("select question, answer, people from ask_log where id = %s", (got["id"],))
        .fetchone()
    )
    assert row["question"] == "How is Child A doing?" and "orbaname" not in row["answer"] + row["question"]
    assert row["people"] == {"Child A": k["children"]["1"]}


def test_a_two_letter_name_and_each_word_of_a_two_word_first_name_never_reach_the_model_or_the_log(
    open_school,
):
    w, c, k = open_school, open_school["conn"], open_school["k"]
    names(w, "Sai Krishna", "Quillson")
    seen(w, "1", "below")
    m = Fake()
    got = q(w, "How is Sai Krishna doing?", m)
    assert got["people"] == {"Child A": k["children"]["1"]}  # the whole name finds the child
    assert "Sai" not in m.payload and "Krishna" not in m.payload
    alone = Fake()
    assert q(w, "How is Sai doing?", alone)["people"] == {
        "Child A": k["children"]["1"]
    }  # "Sai" alone does too
    assert "Sai" not in alone.payload
    # a two-letter first name is found and kept out like any other
    names(w, "Om", "Quillson")
    short = Fake()
    done = q(w, "How is Om doing?", short)
    assert done["people"] == {"Child A": k["children"]["1"]}
    assert not re.search(r"\bOm\b", short.payload)
    # in any other question, in a task's title and in what the model answers
    c.execute(
        "insert into task (tenant_id, title, owner_id) values (%s, 'Call Om''s parents', %s)",
        (k["tenant"], k["staff"]),
    )
    other = Fake()
    got = q(w, "What is pending on me, Om?", other)
    assert not re.search(r"\bOm\b", other.payload) and "a child" in other.payload
    logged = c.execute("select question, answer from ask_log where id = %s", (got["id"],)).fetchone()
    assert not re.search(r"\bOm\b", logged["question"] + logged["answer"])
    leaky = Fake(answer="Om is doing well", used=["F1"])
    shown = q(w, "How is Om doing?", leaky)
    assert shown["answer"].startswith("I could not write this up safely")  # the check by code caught it
    assert not re.search(r"\bOm\b", shown["answer"])


def test_staff_names_are_kept_out_too_and_the_name_read_is_logged_as_the_assistants(open_school):
    w, c, k = open_school, open_school["conn"], open_school["k"]
    boss = c.execute("select name from pii.staff where staff_id = %s", (k["staff"],)).fetchone()["name"]
    first = boss.split()[0]
    c.execute(
        "insert into task (tenant_id, title, owner_id) values (%s, %s, %s)",
        (k["tenant"], f"Ask {first} for the keys", k["staff"]),
    )
    m = Fake()
    got = q(w, f"What is pending on me, {first}?", m)
    assert first not in m.payload and "a colleague" in m.payload
    row = c.execute("select question from ask_log where id = %s", (got["id"],)).fetchone()
    assert first not in row["question"]
    bad = Fake(answer=f"{first} has things to do", used=["F1"])
    assert q(w, "What is pending on me?", bad)["answer"].startswith("I could not write this up safely")
    actors = {
        r["actor"]
        for r in c.execute(
            "select actor from access_log where action in ('read_pii_child_names', 'read_pii_staff_names')"
        ).fetchall()
    }
    assert actors == {"work ask"}  # not 'playbook draft'


def test_the_history_puts_a_childs_name_back_only_while_the_person_may_still_read_about_them(open_school):
    c, k = open_school["conn"], open_school["k"]
    mine = k["children"]["1"]
    other = c.execute("insert into child (tenant_id) values (%s) returning id", (k["tenant"],)).fetchone()[
        "id"
    ]
    c.execute("select set_config('app.staff_id', %s, true)", (str(k["staff"]),))
    readable = lambda ids: {  # noqa: E731
        str(r["id"])
        for r in c.execute("select public.ask_readable_children(%s::uuid[]) as id", (ids,)).fetchall()
    }
    assert readable([mine, str(other)]) == {str(mine)}  # a child of her own class, not one of nobody's
    c.execute("update staff_role_grant set valid_to = current_date where staff_id = %s", (k["staff"],))
    assert readable([mine, str(other)]) == set()  # the class is no longer hers: "Child A" stays "Child A"


def test_the_voice_route_checks_the_days_questions_before_it_pays_for_the_recording(open_school, monkeypatch):
    from engine.adapters import llm, speech

    w, c = open_school, open_school["conn"]
    c.execute("update prompt set active = true where purpose = 'work_ask'")
    c.execute("update config set value = '1' where key = 'work.ask_daily_max'")
    q(w, "What do I teach tomorrow?", Fake())
    sent = []
    monkeypatch.setattr(
        speech, "transcribe", lambda *a, **kw: sent.append(1) or speech.Heard("x", "en-IN", "r")
    )
    monkeypatch.setattr(llm, "generate", lambda *a, **kw: {"answer": "x", "used": []})
    import base64

    got = _route(w, "ask/voice", audio_b64=base64.b64encode(b"audio").decode())
    assert got.status_code == 429 and "enough questions" in got.json()["detail"]
    assert sent == []  # the recording was never sent to the speech service


def test_a_child_outside_my_classes_is_refused_and_nothing_of_them_is_read(open_school):
    w, c, k = open_school, open_school["conn"], open_school["k"]
    other = c.execute("insert into child (tenant_id) values (%s) returning id", (k["tenant"],)).fetchone()[
        "id"
    ]
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name) values (%s, %s, 'Outsidername')",
        (k["tenant"], other),
    )
    m = Fake()
    got = q(w, "How is Outsidername doing?", m)
    assert got["answer"] == "I can only tell you about children in your own classes."
    assert m.sent == [] and got["sources"] == [] and got["people"] == {}
    row = c.execute("select question from ask_log where id = %s", (got["id"],)).fetchone()
    assert "Outsidername" not in row["question"]


def test_a_coordinator_who_reads_the_whole_school_may_ask_about_any_child(open_school):
    w, k = open_school, open_school["k"]
    names(w, "Zorbaname")
    boss = _coordinator(w["conn"], k)
    staff = (
        w["conn"].execute("select staff_id from pii.staff where email = %s", (boss,)).fetchone()["staff_id"]
    )
    got = ask.ask(w["conn"], staff, boss, "How is Zorbaname doing?", Fake(), today=SUNDAY)
    assert got["people"] == {"Child A": k["children"]["1"]}


def test_a_child_with_nothing_recorded_and_a_question_without_a_name_are_said_plainly(open_school):
    w = open_school
    names(w, "Zorbaname")
    assert (
        q(w, "How is Zorbaname doing?", Fake())["answer"] == "I found nothing recorded yet about that child."
    )
    assert q(w, "How is the child doing?", Fake())["answer"].startswith("Say which child")


def test_names_typed_into_other_questions_are_scrubbed_too(open_school):
    names(open_school, "Zorbaname")
    c, k = open_school["conn"], open_school["k"]
    c.execute(
        "insert into task (tenant_id, title, owner_id) values (%s, 'Call Zorbaname''s parents', %s)",
        (k["tenant"], k["staff"]),
    )
    m = Fake()
    got = q(open_school, "What is pending on me, Zorbaname?", m)
    assert "orbaname" not in m.payload and "a child" in m.payload
    assert (
        "orbaname"
        not in c.execute("select question from ask_log where id = %s", (got["id"],)).fetchone()["question"]
    )


def test_something_it_cannot_answer_gets_the_five_examples_and_no_model(open_school):
    m = Fake()
    got = q(open_school, "Write my lesson plan for the year", m)
    assert got["intent"] == "unknown" and m.sent == []
    assert got["answer"].count("\n- ") == 5 and "pending on me" in got["answer"]


@pytest.mark.parametrize(
    "answer, used",
    [
        ("- Phonics at 10:55", ["F2"]),  # a time the facts do not hold
        ("- Phonics", ["F99"]),  # a fact that was not given
        ("- Phonics", []),
        ("- The class is good at phonics", ["F2"]),
        ("", ["F1"]),
    ],
)
def test_an_answer_that_fails_its_checks_is_replaced_by_the_facts(open_school, answer, used):
    got = q(open_school, "What do I teach tomorrow?", Fake(answer, used))
    assert got["answer"].startswith("I could not write this up safely") and "09:40" in got["answer"]
    assert w_model(open_school, got["id"]) is None


def w_model(w, id):
    return w["conn"].execute("select model from ask_log where id = %s", (id,)).fetchone()["model"]


def test_only_the_facts_the_model_used_are_linked(open_school):
    got = q(open_school, "What do I teach tomorrow?", Fake("- Phonics at 09:40", ["F2"]))
    assert len(got["sources"]) == 1 and got["sources"][0]["id"]


def test_every_question_is_logged_and_the_thumbs_are_kept_by_its_door(open_school):
    from tests import rows

    w, c, k = open_school, open_school["conn"], open_school["k"]
    got = q(w, "What do I teach tomorrow?", Fake(), meta={"model": "m", "cost_inr": 0.5})
    row = c.execute("select * from ask_log where id = %s", (got["id"],)).fetchone()
    assert (row["intent"], row["via"], row["model"], float(row["cost_inr"]), row["helpful"]) == (
        "plan",
        "text",
        "m",
        0.5,
        None,
    )
    assert row["staff_id"] == k["staff"] and row["sources"] == got["sources"]
    rows.asking_as(c, {"ask_as": str(k["staff"])})
    c.execute("select public.ask_feedback(%s, false)", (got["id"],))
    assert c.execute("select helpful from ask_log where id = %s", (got["id"],)).fetchone()["helpful"] is False
    assert [str(r["id"]) for r in c.execute("select id from public.ask_history(10)").fetchall()] == [
        str(row["id"])
    ]


def test_a_person_sees_only_their_own_history_and_cannot_mark_another_s_answer(open_school):
    from tests import rows

    w, c, k = open_school, open_school["conn"], open_school["k"]
    mine = q(w, "What do I teach tomorrow?", Fake())
    boss = _coordinator(c, k)
    sid = c.execute("select staff_id from pii.staff where email = %s", (boss,)).fetchone()["staff_id"]
    theirs = ask.ask(c, sid, boss, "What is pending on me?", Fake(), today=SUNDAY)
    rows.asking_as(c, {"ask_as": str(sid)})
    assert [str(r["id"]) for r in c.execute("select id from public.ask_history(10)").fetchall()] == [
        theirs["id"]
    ]
    c.execute("savepoint s")
    with pytest.raises(Exception, match="was not found"):
        c.execute("select public.ask_feedback(%s, true)", (mine["id"],))
    c.execute("rollback to savepoint s")


def test_leaders_read_everyones_log_without_names_and_an_educator_may_not(open_school):
    from tests import rows

    w, c, k = open_school, open_school["conn"], open_school["k"]
    q(w, "What do I teach tomorrow?", Fake())
    boss = _coordinator(c, k)
    sid = c.execute("select staff_id from pii.staff where email = %s", (boss,)).fetchone()["staff_id"]
    rows.asking_as(c, {"ask_as": str(sid)})
    got = c.execute("select * from public.ask_log_list(10)").fetchall()
    assert got and "role_code" in got[0] and "email" not in got[0] and "staff_id" not in got[0]
    rows.asking_as(c, {"ask_as": str(k["staff"])})
    assert c.execute("select * from public.ask_log_list(10)").fetchall() == []


def test_the_pilot_switch_names_the_roles_and_the_database_and_engine_agree(open_school):
    from tests import rows

    w, c, k = open_school, open_school["conn"], open_school["k"]
    c.execute("""update config set value = '{"roles": ["coordinator"]}' where key = 'work.ask'""")
    assert not ask.open_to(c, k["staff"])
    with pytest.raises(ask.Refused, match="not open to you") as no:
        q(w, "What do I teach tomorrow?", Fake())
    assert no.value.status == 403
    rows.asking_as(c, {"ask_as": str(k["staff"])})
    assert c.execute("select public.ask_open() as o").fetchone()["o"] is False
    c.execute("""update config set value = '{"roles": ["class_teacher"]}' where key = 'work.ask'""")
    assert ask.open_to(c, k["staff"]) and c.execute("select public.ask_open() as o").fetchone()["o"] is True
    c.execute("""update config set value = '"all"' where key = 'work.ask'""")
    c.execute("""update config set value = '{"roles": ["coordinator"]}' where key = 'work.on'""")
    assert (
        not ask.open_to(c, k["staff"]) and c.execute("select public.ask_open() as o").fetchone()["o"] is False
    )


def test_enough_questions_for_today_and_an_empty_or_long_question_are_refused(open_school):
    w, c = open_school, open_school["conn"]
    with pytest.raises(ask.Refused, match="Type your question"):
        q(w, "   ", Fake())
    with pytest.raises(ask.Refused, match="under 500"):
        q(w, "x" * 501, Fake())
    c.execute("update config set value = '1' where key = 'work.ask_daily_max'")
    q(w, "What do I teach tomorrow?", Fake())
    with pytest.raises(ask.Refused, match="enough questions") as no:
        q(w, "What do I teach tomorrow?", Fake())
    assert no.value.status == 429


# ---------------------------------------------------------------- the routes


def _route(w, path, **body):
    return w["client"].post(f"/work/{path}", json={"actor": w["k"]["email"], **body})


def test_the_route_answers_503_until_the_prompt_is_switched_on(open_school):
    # the seed switches v1 on (PR 1749, 16/16 on the server): the refusal is proved with the prompt switched off here
    open_school["conn"].execute("update prompt set active = false where purpose = 'work_ask'")
    got = _route(open_school, "ask", question="What do I teach tomorrow?")
    assert got.status_code == 503 and got.json()["detail"] == "The assistant is not switched on yet."


def test_the_route_with_an_active_prompt_answers_and_the_voice_route_goes_through_the_speech_adapter(
    open_school, monkeypatch
):
    from engine.adapters import llm, speech

    w, c = open_school, open_school["conn"]
    c.execute("update prompt set active = true where purpose = 'work_ask'")
    fake = Fake()
    monkeypatch.setattr(
        llm,
        "generate",
        lambda conn, purpose, vars_, **kw: (kw["meta"].update(model="fake-model", cost_inr=0.1), fake(vars_))[
            1
        ],
    )
    monkeypatch.setattr(c, "commit", lambda: None)
    got = _route(w, "ask", question="What is pending on me?")
    assert got.status_code == 200 and got.json()["intent"] == "pending"
    heard = speech.Heard("what is pending on me", "en-IN", "r1")
    monkeypatch.setattr(speech, "transcribe", lambda audio, name, terms, **kw: heard)
    import base64

    voice = _route(w, "ask/voice", audio_b64=base64.b64encode(b"audio").decode())
    assert voice.status_code == 200 and voice.json()["heard"] == "what is pending on me"
    assert c.execute("select count(*) n from ask_log where via = 'voice'").fetchone()["n"] == 1
    monkeypatch.setattr(
        speech, "transcribe", lambda *a, **kw: (_ for _ in ()).throw(speech.SpeechError("no key"))
    )
    off = _route(w, "ask/voice", audio_b64=base64.b64encode(b"audio").decode())
    assert off.status_code == 503 and "Voice is not switched on" in off.json()["detail"]
    assert _route(w, "ask/voice", audio_b64="!!").status_code == 422


def test_the_route_refuses_someone_the_pilot_does_not_reach_and_a_stranger(open_school):
    w, c = open_school, open_school["conn"]
    c.execute("""update config set value = '{"roles": ["coordinator"]}' where key = 'work.ask'""")
    assert _route(w, "ask", question="x").status_code == 403
    assert (
        w["client"].post("/work/ask", json={"actor": "nobody@example.test", "question": "x"}).status_code
        == 403
    )


def test_the_seed_holds_its_prompt_active_its_cases_and_its_bar():
    seed = db.REPO_ROOT / "supabase" / "seed"
    rows_ = [
        r for r in json.loads((seed / "prompts.json").read_text())["prompts"] if r["purpose"] == ask.PURPOSE
    ]
    assert [(r["version"], r["active"]) for r in rows_] == [(1, True)]  # switched on once its eval met the bar (PR 1749)
    text = (seed / rows_[0]["text_file"]).read_text()
    assert all(text.count(v) == 1 for v in ("{{today}}", "{{question}}", "{{intent}}", "{{facts}}"))
    gold = json.loads((seed / "work_ask_gold.json").read_text())
    assert len({c["id"] for c in gold["cases"]}) == len(gold["cases"]) >= 12
    assert {c["intent"] for c in gold["cases"]} == {"plan", "howto", "child", "pending", "instruction"}
    bars = [
        t
        for t in json.loads((seed / "thresholds.json").read_text())["thresholds"]
        if t["key"] == f"eval.{ask.PURPOSE}.passed"
    ]
    assert [b["value"] for b in bars] == [1]


def test_the_gold_cases_pass_their_own_checks_with_a_model_that_answers_from_the_facts():
    got = ask.evaluate(Fake_gold())
    assert got["n"] >= 12 and [r for r in got["rows"] if r["problems"]] == []


class Fake_gold(Fake):
    """The right answer to every gold case: its facts as bullets."""


def test_when_the_model_cannot_be_asked_the_facts_are_given_as_they_are(open_school):
    """The day's money spent (budget 0): the real adapter refuses before any call, and the person is given the facts, not an error."""
    w, c, k = open_school, open_school["conn"], open_school["k"]
    c.execute("update prompt set active = true where purpose = 'work_ask'")
    c.execute("update config set value = '0' where key = 'llm.daily_budget_inr'")
    c.execute(
        "insert into task (tenant_id, title, owner_id) values (%s, 'Send the slips', %s)",
        (k["tenant"], k["staff"]),
    )
    got = _route(w, "ask", question="What is pending on me?")
    assert got.status_code == 200
    body = got.json()
    assert (
        body["answer"].startswith("I could not write this up safely") and "Send the slips" in body["answer"]
    )
    assert [s["kind"] for s in body["sources"]] == ["task"]
    assert c.execute("select model from ask_log where id = %s", (body["id"],)).fetchone()["model"] is None
