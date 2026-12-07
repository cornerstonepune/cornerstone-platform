"""Hidden (the relay, ADR 0164 items 3, 4): a Chatwoot that fails posts nothing and records nothing, one failure never
stops the others, and a child is logged once, when a note about them is posted. Fake Chatwoot; rows rolled back."""

import os

import psycopg
import pytest

from engine.desk import relay
from tests import parent_desk_rows as desk
from tests import test_desk_relay as vis
from tests.test_desk_relay import FakeChat, Flaky, chats_of

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

school = vis.school


class Down(FakeChat):
    def find_conversation(self, phone):
        raise RuntimeError("Chatwoot is not answering")


def logged(s, child):
    got = s["c"].execute(
        "select count(*) as n from access_log where tenant_id = %s and child_id = %s and action = 'relay_request'",
        (s["tenant"], child),
    )
    return got.fetchone()["n"]


def test_chatwoot_down_stops_the_run_posts_nothing_records_nothing_and_commits_nothing(school):
    desk.file(school, school["a"]["parent"], "concern", body="One")
    desk.file(school, school["b"]["parent"], "concern", body="Two")
    called, failures = [], []
    with pytest.raises(RuntimeError):
        relay.relay(
            school["c"], school["tenant"], Down({}), lambda: called.append(1), lambda: failures.append(1)
        )
    assert chats_of(school) == [] and called == [] and failures == []


def test_the_middle_of_three_failing_leaves_the_first_and_last_posted(school):
    a, b = school["a"], school["b"]
    first = desk.file(school, a["parent"], "concern", body="First")
    desk.file(school, b["parent"], "concern", body="Second")
    third = desk.file(school, a["parent"], "grievance", body="Third")
    chat = Flaky({"9000000101": 5, "9000000201": 6}, broken={6})
    called = []
    assert relay.relay(school["c"], school["tenant"], chat, lambda: called.append(1)) == (2, 1)
    assert sorted(str(r["request_id"]) for r in chats_of(school)) == sorted([str(first), str(third)])
    assert len(called) == 2


def test_a_failed_post_logs_nothing_said_and_is_tried_again(school):
    a = school["a"]
    desk.file(school, a["parent"], "concern", a["child"], body="Again")
    assert relay.relay(school["c"], school["tenant"], Flaky({"9000000101": 5}, broken={5})) == (0, 1)
    assert relay.relay(school["c"], school["tenant"], FakeChat({"9000000101": 5})) == (1, 0)
    assert len(chats_of(school)) == 1


def test_a_child_posted_about_is_logged_once(school):
    a = school["a"]
    desk.file(school, a["parent"], "concern", a["child"])
    relay.relay(school["c"], school["tenant"], FakeChat({}))
    relay.relay(school["c"], school["tenant"], FakeChat({"9000000101": 5}))
    relay.relay(school["c"], school["tenant"], FakeChat({"9000000101": 5}))
    assert logged(school, a["child"]) == 1


def test_the_waiting_door_names_no_child(school):
    a = school["a"]
    desk.file(school, a["parent"], "concern", a["child"])
    rows = (
        school["c"]
        .execute("select * from pii.relay_waiting(%s, now() - interval '1 day')", (school["tenant"],))
        .fetchall()
    )
    assert rows and set(rows[0].keys()) == {"id", "phone"}
    assert logged(school, a["child"]) == 0


def test_the_doors_are_the_engines_alone(school):
    for role in ("app_web", "anon", "authenticated"):
        got = (
            school["c"]
            .execute(
                "select has_function_privilege(%s, 'pii.relay_request(uuid, uuid)', 'execute') as yes",
                (role,),
            )
            .fetchone()
        )
        assert got["yes"] is False


def test_the_engine_can_no_longer_run_the_old_door(school):
    got = (
        school["c"]
        .execute(
            "select has_function_privilege('app_engine', 'pii.requests_to_relay(uuid, timestamptz)', 'execute') as yes"
        )
        .fetchone()
    )
    assert got["yes"] is False


def test_another_schools_request_is_not_read_and_its_child_not_logged(school):
    a = school["a"]
    request = desk.file(school, a["parent"], "concern", a["child"])
    other = school["c"].execute("select gen_random_uuid() as id").fetchone()["id"]
    with pytest.raises(LookupError):
        relay.details(school["c"], other, request)
    assert logged(school, a["child"]) == 0
    assert relay.details(school["c"], school["tenant"], request)["kind"] == "concern"


class LostDb(FakeChat):
    def labels(self, conversation):
        raise psycopg.OperationalError("the connection is gone")


def test_a_lost_database_stops_the_run(school):
    desk.file(school, school["a"]["parent"], "concern", body="One")
    desk.file(school, school["b"]["parent"], "concern", body="Two")
    failures = []
    with pytest.raises(psycopg.OperationalError):
        relay.relay(
            school["c"],
            school["tenant"],
            LostDb({"9000000101": 5, "9000000201": 6}),
            failed=lambda: failures.append(1),
        )
    assert failures == []
