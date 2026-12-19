"""Ticket types from the parent notes (ADR 0263): a parent's words sort the ticket by the school's own rows, a type can
have its own owner and escalation, and a type the class does not see stays off the class's queue and phones. The
messages are made up, written the way parents wrote in the 5,446 conversations; every row is rolled back."""

import datetime as dt
import os

import pytest

from engine.core import db
from engine.desk import alerts, classify, escalate, tickets
from tests import ticket_rows as tr

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
K2F = "class-k2-f"
KEY_P, KEY_A = "B" + "x" * 86, "a" * 22  # a browser's push keys, made up


@pytest.fixture
def school():
    with db.connect() as c:
        s = tr.a_ticket_school(c)
        yield s
        c.rollback()


def kind(s, words):
    k = classify.classify(s["c"], s["tenant"], words)
    return k.code if k else None


@pytest.mark.parametrize(
    ("words", "want"),
    [
        ("Hi ma'am, Aarav will be on leave today. Thank you", "absence"),
        ("We will be 10 min late for pickup today", "pickup"),
        ("His grandfather will pick him up today", "pickup"),
        ("She has a slight cold, the syrup is in her bag", "health"),
        ("Leave today, she has fever since last night", "health"),  # the more serious of the two
        ("Her tiffin has been coming back full this week", "food"),
        ("He came home wearing someone else's shoes", "belongings"),
        ("Paid the fee for Q2, payment proof attached", "fees"),
        ("Can she attend daycare on Friday from 9 to 5?", "daycare"),
        ("A different bus came this morning, nobody told us", "transport"),
        ("The T-shirt is small, when can I exchange the size?", "uniform"),
        ("Is there a dress code for tomorrow's event?", "events"),
        ("We could not find her in the photos on the drive", "photos"),
        ("The notebooks for homework never come home", "academics"),
        ("I would like to meet you to discuss her progress", "meeting"),
        (
            "We have a doctor's appointment, we will pick her at 1",
            "pickup",
        ),  # an appointment is not a meeting
        ("Since last week she cries before the bus every morning", "upset"),
        ("Another child bit her today, there is a mark", "peer"),
        ("Did she have a fall at school today? Her lip is bruised", "injury"),
        (
            "He fell from his cycle at home, please go easy in sports",
            "health",
        ),  # hurt at home: health, not injury
        ("This is the third time nobody has responded, it is unacceptable", "grievance"),
        ("She is complaining of a stomach ache, please call if it gets worse", "health"),
        ("Thank you", None),
        ("She looks so cute in the class photo", "photos"),  # "cute" is not a cut
        ("Thank you for the execution of the annual day", "events"),
        ("He is fighting a cold since Monday", "health"),
        ("Paid 1001 by UPI", "fees"),
        ("We would like to discuss the fee installment", "fees"),  # private beats a class-visible meeting
        ("Sorry for the late reply, fee paid", "fees"),
    ],
)
def test_the_schools_words_sort_a_message(school, words, want):
    assert kind(school, words) == want


def test_a_mistyped_word_is_skipped_and_a_type_without_words_is_never_picked(school):
    s, c = school, school["c"]
    c.execute(
        "update ticket_type set words = array['(unclosed', 'syrup'] where tenant_id = %s and code = 'health'",
        (s["tenant"],),
    )
    assert kind(s, "the syrup is in her bag") == "health"
    assert kind(s, "a concern about other things") is None  # 'concern' and 'other' carry no words


def test_a_first_message_opens_at_its_words_type_when_more_serious_than_the_label(school):
    s = school
    chat = tr.Labels({6001: [K2F]})
    assert (
        tickets.parent_wrote(s["c"], s["tenant"], chat, 6001, tr.NOW, words="Paid the fee for Q2") == "opened"
    )
    t = tr.the_ticket(s, 6001)
    assert (t["type_code"], t["level"], t["class_label"]) == ("fees", 2, K2F)
    chat = tr.Labels({6002: ["events", K2F]})  # a label of level 1; the words say level 4
    tickets.parent_wrote(
        s["c"], s["tenant"], chat, 6002, tr.NOW, words="She got hurt at school during sports"
    )
    assert (tr.the_ticket(s, 6002)["type_code"], tr.the_ticket(s, 6002)["level"]) == ("injury", 4)
    chat = tr.Labels({6003: ["grievance", K2F]})  # the label is more serious: it stays
    tickets.parent_wrote(s["c"], s["tenant"], chat, 6003, tr.NOW, words="will be late today")
    assert tr.the_ticket(s, 6003)["type_code"] == "grievance"


def test_a_number_no_family_has_stays_an_admissions_ticket_whatever_it_says(school):
    s = school
    chat = tr.Labels({6004: []})
    tickets.parent_wrote(s["c"], s["tenant"], chat, 6004, tr.NOW, is_parent=False, words="fee for grade 2?")
    assert tr.the_ticket(s, 6004)["type_code"] == "admissions"


def test_later_words_raise_an_open_ticket_and_lesser_ones_leave_it(school):
    s, c = school, school["c"]
    chat = tr.Labels({6005: [K2F]})
    tickets.parent_wrote(c, s["tenant"], chat, 6005, tr.NOW, words="She will be late today")
    first = tr.the_ticket(s, 6005)
    assert (first["type_code"], first["level"]) == ("pickup", 2)
    later = tr.NOW + dt.timedelta(minutes=30)
    tickets.parent_wrote(c, s["tenant"], chat, 6005, later, words="Also another child bit her yesterday")
    t = tr.the_ticket(s, 6005)
    assert (t["type_code"], t["level"]) == ("peer", 3)
    assert t["reply_due"] > later and t["reply_due"] != first["reply_due"]
    assert tr.levels(s, t["id"])[-2:] == [("typed", 3), ("level_up", 3)]
    tickets.parent_wrote(c, s["tenant"], chat, 6005, later, words="Thank you, and she forgot her bottle")
    assert (tr.the_ticket(s, 6005)["type_code"], tr.the_ticket(s, 6005)["level"]) == ("peer", 3)


def test_words_inside_other_words_and_a_knock_at_home_are_not_an_injury_or_a_fight(school):
    for words in (
        "She looks so cute today",
        "The plan was well executed",
        "He hit his head at home yesterday",
        "She fell asleep in class today",
        "He fell in the park yesterday, so he won't be in school today",
        "She cut her finger at our home, she will be in school tomorrow",
        "Thank you many times!",
        "A bit disappointed she could not dance today",
        "Her new class is in Room 101",
    ):
        assert kind(school, words) not in ("injury", "peer", "grievance", "meeting"), words


def test_a_fee_complaint_stays_private_at_the_complaints_level(school):
    k = classify.classify(school["c"], school["tenant"], "Fees paid but no receipt, third time, unacceptable")
    assert (k.code, k.level, k.also) == ("fees", 4, ())


def test_a_childs_safety_outranks_a_fee_and_the_founders_are_told_as_well(school):
    s, c = school, school["c"]
    k = classify.classify(c, s["tenant"], "Fee paid. Also he got hurt at school today, his knee was bleeding")
    assert (k.code, k.level, k.also) == ("injury", 4, ("founder", "owner"))
    k = classify.classify(c, s["tenant"], "Paid the fee. Another child bit her today")
    assert (k.code, k.also) == ("peer", ("founder", "owner"))
    assert classify.classify(c, s["tenant"], "She got hurt at school today, bleeding").also == ()
    for who in ("teacher", "founder"):
        tr.as_staff(
            s,
            who,
            "select public.push_subscribe(%s, %s, %s)",
            (f"https://push.example.test/{who}", KEY_P, KEY_A),
        )
    words = "Fee paid. Also he got hurt at school today, bleeding"
    tickets.parent_wrote(c, s["tenant"], tr.Labels({6009: [K2F]}), 6009, tr.NOW, words=words)
    push = Pushed()
    alerts.tell_new(c, s["tenant"], tr.the_ticket(s, 6009)["id"], push, words)
    assert sorted(e.rsplit("/", 1)[1] for e in push.sent) == ["founder", "teacher"]


def test_a_reopened_ticket_takes_the_type_of_its_new_words(school):
    s, c = school, school["c"]
    chat = tr.Labels({6007: [K2F]})
    tickets.parent_wrote(c, s["tenant"], chat, 6007, tr.NOW, words="She will be on leave today")
    c.execute("update ticket set state = 'resolved', resolved_at = %s where conversation = 6007", (tr.NOW,))
    later = tr.NOW + dt.timedelta(hours=2)
    said = tickets.parent_wrote(
        c, s["tenant"], chat, 6007, later, words="He got hurt at school, it was bleeding"
    )
    t = tr.the_ticket(s, 6007)
    assert said == "reopened" and (t["type_code"], t["level"], t["state"]) == ("injury", 4, "open")


def test_a_fee_message_moves_a_class_ticket_to_the_desk_and_a_late_ticket_stays_late(school):
    s, c = school, school["c"]
    chat = tr.Labels({6008: [K2F]})
    tickets.parent_wrote(c, s["tenant"], chat, 6008, tr.NOW, words="We will be late for pickup today")
    late = tr.NOW - dt.timedelta(minutes=5)
    c.execute("update ticket set reply_due = %s where conversation = 6008", (late,))
    assert tickets.parent_wrote(c, s["tenant"], chat, 6008, tr.NOW, words="Also, the fee is paid") == "raised"
    assert tr.the_ticket(s, 6008)["type_code"] == "fees"
    assert (
        tickets.parent_wrote(c, s["tenant"], chat, 6008, tr.NOW, words="and she forgot her bottle")
        == "parent_wrote"
    )
    assert tr.the_ticket(s, 6008)["type_code"] == "fees"  # lesser class words leave a private type
    tickets.parent_wrote(
        c, s["tenant"], chat, 6008, tr.NOW, words="She got hurt at school, her lip is bleeding"
    )
    t = tr.the_ticket(s, 6008)
    assert (t["type_code"], t["level"]) == ("injury", 4) and t["reply_due"] == late  # raised, still late


class Pushed:
    configured = True

    def __init__(self):
        self.sent: list[str] = []

    def send(self, device, payload):
        self.sent.append(device["endpoint"])
        return "sent"


def test_a_fee_ticket_alerts_only_the_people_its_type_names(school):
    s, c = school, school["c"]
    for who in ("teacher", "head", "founder"):
        tr.as_staff(
            s,
            who,
            "select public.push_subscribe(%s, %s, %s)",
            (f"https://push.example.test/{who}", KEY_P, KEY_A),
        )
    fee = a_ticket(s, 6104, "fees")
    got = c.execute("select endpoint from public.ticket_push_targets(%s, %s)", (s["tenant"], fee)).fetchall()
    assert sorted(r["endpoint"].rsplit("/", 1)[1] for r in got) == ["founder"]


def test_words_after_a_reply_raise_the_ticket_on_the_new_levels_deadline(school):
    s, c = school, school["c"]
    chat = tr.Labels({6006: [K2F]})
    tickets.parent_wrote(c, s["tenant"], chat, 6006, tr.NOW, words="We will be late for pickup today")
    c.execute("update ticket set replied_at = %s where conversation = 6006", (tr.NOW,))
    later = tr.NOW + dt.timedelta(hours=1)
    said = tickets.parent_wrote(
        c, s["tenant"], chat, 6006, later, words="He has an injury near his eye from school yesterday"
    )
    t = tr.the_ticket(s, 6006)
    assert said == "raised" and (t["type_code"], t["level"]) == ("injury", 4)
    assert t["replied_at"] is None and t["reply_due"] == later + dt.timedelta(
        minutes=60
    )  # level 4: 60 min, always
    again = tickets.parent_wrote(c, s["tenant"], chat, 6006, later, words="Thank you")
    assert again == "parent_wrote"


def a_ticket(s, conversation, type_code, level=2, label=K2F):
    return s["c"].execute(
        "insert into ticket (tenant_id, source, conversation, class_label, type_code, level, reply_due)"
        " values (%s, 'whatsapp', %s, %s, %s, %s, now() + interval '1 day') returning id",
        (s["tenant"], conversation, label, type_code, level),
    ).fetchone()["id"]  # fmt: skip


def test_a_fee_ticket_is_kept_from_the_class_and_shown_to_the_desk(school):
    s = school
    fee = a_ticket(s, 6101, "fees")
    pickup = a_ticket(s, 6102, "pickup")
    mine = {r["id"] for r in tr.as_staff(s, "teacher", "select id from public.my_tickets()")}
    assert pickup in mine and fee not in mine
    row = tr.as_staff(s, "founder", "select owner_role from public.my_tickets() where id = %s", (fee,))
    assert row == [{"owner_role": "founder"}]


def test_a_late_fee_ticket_tells_the_founders_and_a_raised_one_follows_its_level(school):
    s, c = school, school["c"]
    fee = a_ticket(s, 6103, "fees")
    c.execute("update ticket set reply_due = %s where id = %s", (tr.NOW - dt.timedelta(minutes=5), fee))
    mail = tr.FakeMail()
    escalate.tick(c, s["tenant"], tr.NOW, mail, "https://site.example.test")
    to = {a for sent, _, _ in mail.sent for a in sent}
    assert s["holders"]["founder"] in to and s["holders"]["head"] not in to
    raised = tr.NOW - dt.timedelta(minutes=10)  # a new deadline: its reminders start again
    c.execute("update ticket set level = 4, reply_due = %s where id = %s", (raised, fee))
    mail = tr.FakeMail()
    escalate.tick(c, s["tenant"], tr.NOW, mail, "https://site.example.test")
    to = {a for sent, _, _ in mail.sent for a in sent}
    assert s["holders"]["head"] in to  # above the type's level: level 4's owner, the head


def test_the_seed_keeps_a_schools_edit_and_brings_types_only_when_asked(school):
    s, c = school, school["c"]
    c.execute("update ticket_type set level = 3 where tenant_id = %s and code = 'pickup'", (s["tenant"],))
    c.execute("select internal.ticket_seed(%s)", (s["tenant"],))
    assert c.execute(
        "select level from ticket_type where tenant_id = %s and code = 'pickup'", (s["tenant"],)
    ).fetchone()["level"] == 3  # fmt: skip
    c.execute("select internal.ticket_seed(%s, true)", (s["tenant"],))
    assert c.execute(
        "select level from ticket_type where tenant_id = %s and code = 'pickup'", (s["tenant"],)
    ).fetchone()["level"] == 2  # fmt: skip
