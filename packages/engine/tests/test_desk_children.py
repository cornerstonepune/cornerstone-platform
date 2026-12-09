"""The child's first name beside the parent on the educators' tickets page (ADR 0150 item 7, drawing E2), against the
fake Chatwoot of test_desk_inbox.py and a fake door: no network, no database. The phone is turned into ten digits
inside the engine and goes only to the door; it never comes back out. Every name and number is made up."""

from fastapi.testclient import TestClient

from engine.api.app import app
from engine.api.routes import desk
from engine.desk import inbox
from tests.test_desk_inbox import K2F, K2G, T0, FakeChat, conv, msg

GRADE3B = "class-grade-3-b"


class FakeKids:
    """The door: {ten-digit phone: [(first name, class label)]}; every call kept in `calls`."""

    def __init__(self, families):
        self.families = families
        self.calls: list = []

    def __call__(self, phone, labels):
        self.calls.append((phone, None if labels is None else list(labels)))
        return [n for n, lbl in self.families.get(phone, []) if labels is None or lbl in labels]


def family_desk():
    return FakeChat(
        [
            conv(61, [K2F, "absence"], "open", msg(1, 0, "Arjun is away", T0 - 3600), name="Priya Shah"),
            # a sibling in Grade 3 B: the same phone, another class
            conv(62, [GRADE3B], "open", msg(2, 0, "About Tara", T0 - 1800), name="Priya Shah"),
            # no class yet (two children in two classes): only the coordinator sees it
            conv(63, ["grievance"], "open", msg(3, 0, "The fee receipt", T0 - 900), name="Priya Shah"),
            # a number from abroad: never looked up
            conv(64, [K2F], "open", msg(4, 0, "Hello", T0 - 600), name="Sam", phone="+447700900123"),
        ]
    )


FAMILY = {"9000000101": [("Arjun", K2F), ("Tara", GRADE3B)]}
PHONE_DIGITS = ("9000000101", "447700900123")


def test_children_are_said_as_the_page_says_them():
    assert inbox.child_words([]) is None
    assert inbox.child_words(["Arjun"]) == "Arjun"
    assert inbox.child_words(["Ishaan", " Tara "]) == "Ishaan and Tara"
    assert inbox.child_words(["Asha", "", "Ravi", "Meera"]) == "Asha, Ravi and Meera"


def test_an_educator_of_k2_f_sees_the_k2_f_child_only_and_the_phone_goes_only_to_the_door():
    kids = FakeKids(FAMILY)
    rows = inbox.queue(family_desk(), labels=[K2F], every=False, show="all", kids=kids)
    by_id = {r["id"]: r for r in rows}
    assert by_id[61]["child"] == "Arjun"
    assert by_id[64]["child"] is None  # +44: not one of the school's numbers
    assert set(by_id) == {61, 64}
    assert kids.calls == [("9000000101", [K2F])]  # ten digits, and only the class the caller teaches
    assert not any(d in str(rows) for d in PHONE_DIGITS)


def test_the_coordinator_is_told_both_children_for_a_chat_with_no_class_yet():
    kids = FakeKids(FAMILY)
    rows = {r["id"]: r for r in inbox.queue(family_desk(), labels=[], every=True, show="all", kids=kids)}
    assert rows[61]["child"] == "Arjun"
    assert rows[62]["child"] == "Tara"
    assert rows[63]["child"] == "Arjun and Tara"
    assert ("9000000101", None) in kids.calls


def test_a_ticket_names_the_child_and_no_door_means_no_child():
    d = family_desk()
    t = inbox.ticket(d, 61, labels=[K2F, K2G], every=False, kids=FakeKids(FAMILY))
    assert t["child"] == "Arjun"
    assert inbox.ticket(d, 61, labels=[K2F], every=False)["child"] is None
    assert not any(x in str(t) for x in PHONE_DIGITS)


def test_the_routes_give_the_child_and_never_the_phone(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", "k")
    kids = FakeKids(FAMILY)
    app.dependency_overrides[desk.get_chat] = family_desk
    app.dependency_overrides[desk.get_kids] = lambda: kids
    try:
        key = {"X-Engine-Key": "k"}
        client = TestClient(app)
        got = client.get(f"/desk/chats?labels={K2F}&show=all", headers=key)
        assert got.status_code == 200
        assert {r["id"]: r["child"] for r in got.json()} == {61: "Arjun", 64: None}
        one = client.get(f"/desk/chats/61?labels={K2F}", headers=key)
        assert one.status_code == 200 and one.json()["child"] == "Arjun"
        assert not any(d in got.text + one.text for d in PHONE_DIGITS)
    finally:
        app.dependency_overrides.clear()
