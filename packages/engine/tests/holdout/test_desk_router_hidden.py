"""Hidden (Chatwoot router, ADR 0147 items 8, 10, 11): forged and stale calls, unknown and foreign numbers, a parent
with children in two classes, the token never kept, the send switch, and nothing printed. Fake Chatwoot, no network;
all rows made up and rolled back."""

import json
import logging
import os
import time

import pytest

from engine.core import db
from engine.desk import router
from tests import parent_desk_rows as desk
from tests.test_desk_router import SECRET, SIGN_IN, FakeChat, event, links, post

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        monkeypatch.setenv(router.SECRET_ENV, SECRET)
        for name in (router.SEND_ENV, router.TEAMS_ENV, router.SIGN_IN_ENV):
            monkeypatch.delenv(name, raising=False)
        yield s
        c.rollback()


@pytest.fixture
def chat():
    return FakeChat(["absence"])


@pytest.fixture
def client(school, chat):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app
    from engine.api.routes import desk as desk_routes

    app.dependency_overrides[deps.get_conn] = lambda: school["c"]
    app.dependency_overrides[desk_routes.get_chat] = lambda: chat
    try:
        with TestClient(app) as cl:
            yield cl
    finally:
        app.dependency_overrides.pop(deps.get_conn, None)
        app.dependency_overrides.pop(desk_routes.get_chat, None)


def _second_child(s, family):
    c, t = s["c"], s["tenant"]
    kid = c.execute(
        "insert into child (tenant_id, band, active) values (%s, 'K2', true) returning id", (t,)
    ).fetchone()["id"]
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, 'Sibling', 'Testfamily')",
        (t, kid),
    )
    c.execute(
        "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)", (kid, t, family)
    )
    return kid


def _send_on(monkeypatch):
    monkeypatch.setenv(router.SEND_ENV, "on")
    monkeypatch.setenv(router.SIGN_IN_ENV, SIGN_IN)


def test_a_stale_signed_call_is_refused(school, client, chat):
    got = post(client, event("+91 90000 00101"), at=int(time.time()) - router.MAX_AGE_S - 60)
    assert got.status_code == 401 and chat.calls == []


def test_a_missing_signature_is_refused(school, client, chat):
    got = client.post(
        "/desk/chatwoot", content=event("+91 90000 00101"), headers={"Content-Type": "application/json"}
    )
    assert got.status_code == 401 and chat.calls == []


def test_with_no_secret_configured_every_call_is_refused(school, client, chat, monkeypatch):
    monkeypatch.delenv(router.SECRET_ENV)
    got = post(client, event("+91 90000 00101"), secret="")
    assert got.status_code == 500 and chat.calls == [] and links(school) == []


@pytest.mark.parametrize("phone", ["+91 99999 99999", "+44 7700 900123", "12345", ""])
def test_a_number_held_by_no_parent_labels_nothing_and_sends_nothing(
    school, client, chat, monkeypatch, phone
):
    _send_on(monkeypatch)
    assert post(client, event(phone)).json() == {"routed": "unknown"}
    assert chat.calls == [] and links(school) == []


def test_a_parent_with_children_in_two_classes_is_never_labelled_with_either(
    school, client, chat, monkeypatch
):
    monkeypatch.setenv(router.TEAMS_ENV, json.dumps({"class-k2-f": 4}))
    desk.enrol(school, _second_child(school, school["a"]["family"]))
    assert post(client, event("+91 90000 00102")).json() == {"routed": "office"}
    assert not [c for c in chat.calls if c[0] in ("set_labels", "assign_team")]


def test_a_child_with_a_class_and_a_sibling_with_none_is_left_for_the_office(school, client, chat):
    _second_child(school, school["a"]["family"])
    assert post(client, event("+91 90000 00101")).json() == {"routed": "office"}
    assert not [c for c in chat.calls if c[0] in ("set_labels", "assign_team")]


def test_the_token_is_never_stored_in_plain_text(school, client, chat, monkeypatch):
    _send_on(monkeypatch)
    post(client, event("+91 90000 00101"))
    ((_, _, text, _),) = chat.sent()
    token = text.split("?token=")[1].split()[0]
    assert len(token) >= 32
    (row,) = links(school)
    assert all(token not in str(v) for v in row.values())


@pytest.mark.parametrize("value", ["1", "true", "yes", "off", ""])
def test_only_on_turns_sending_on(school, client, chat, monkeypatch, value):
    monkeypatch.setenv(router.SEND_ENV, value)
    monkeypatch.setenv(router.SIGN_IN_ENV, SIGN_IN)
    post(client, event("+91 90000 00101"))
    assert chat.sent() == [] and links(school) == []


def test_sending_on_without_a_sign_in_page_sends_nothing(school, client, chat, monkeypatch):
    monkeypatch.setenv(router.SEND_ENV, " ON ")
    post(client, event("+91 90000 00101"))
    assert chat.sent() == [] and links(school) == []


def test_labels_already_on_the_chat_are_kept_once(school, client, chat):
    chat.held = ["grievance", "class-k2-f"]
    post(client, event("+91 90000 00101"))
    sets = [c for c in chat.calls if c[0] == "set_labels"]
    assert all(sorted(c[2]) == ["class-k2-f", "grievance"] for c in sets)


def test_nothing_printed_or_logged_carries_a_name_a_phone_or_the_token(
    school, client, chat, monkeypatch, capsys, caplog
):
    _send_on(monkeypatch)
    caplog.set_level(logging.DEBUG)
    post(client, event("+91 90000 00101"))
    post(client, event("+91 99999 99999"))
    token = chat.sent()[0][2].split("?token=")[1].split()[0]
    out = capsys.readouterr()
    said = out.out + out.err + caplog.text
    for secret in ("9000000101", "90000 00101", "9999999999", "AParent", "AChild", "Testfamily", token):
        assert secret not in said
