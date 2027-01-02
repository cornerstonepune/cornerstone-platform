"""Each service reaches the database as a role of its own (goals/p1-the-roles-hold.yaml).

The privileges are read back from the database itself (`has_table_privilege` and its kin), as the migrations left
them, so a grant wider than a service's code needs fails here whatever a migration's comment says. That a grant is
wide enough is the browser suite's to show: CI runs it with the website and the engine connected as these roles.
"""

import os
import uuid

import psycopg
import pytest

from engine.core import db, roster
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

ROLES = ("app_web", "app_engine")
WRITES = ("INSERT", "UPDATE", "DELETE", "TRUNCATE")
# Every write the website makes (apps/web/app and lib, each `insert into` and `update`): a person's reading or
# judgement, an override of a prescription, a skill set edited or approved, the approved table of mistakes' charges,
# and an error a page raised.
WEB_WRITES = {
    "public.read_correction": {"INSERT"},
    "public.item_result": {"UPDATE"},
    "public.prescription": {"UPDATE"},
    "public.skill": {"UPDATE"},
    "public.config": {"UPDATE"},
    # an error a page raised, for the live watcher (goals/p2-live-is-watched.yaml)
    "public.web_error": {"INSERT"},
    # a wrong password for an email, so too many make it wait (goals/p2-live-recovers.yaml)
    "public.sign_in_failure": {"INSERT"},
    # a link a person sets their own password with, and each ask for one (goals/auth-email-password.yaml). The website
    # also marks a link used, closed or sent — three columns, so it is no table-wide UPDATE and does not show here;
    # which columns exactly is tests/test_password_rules.py.
    "public.password_link": {"INSERT"},
    "public.password_ask": {"INSERT"},
    # a note from staff for GitHub, added and its words never changed; the website also says how its sending went, three
    # columns, which tests/test_feedback_rules.py holds (goals/feed_report_from_the_tool.yaml)
    "public.staff_note": {"INSERT"},
    # the screenshot sent with a note (ADR 0242): added, never changed; a trigger refuses any change for every role
    "public.staff_note_shot": {"INSERT"},
    # a person's approval of a way of asking, and "I've looked at this" on a level suggested for review: rows of the one
    # approval list, added and never changed (goals/e0-english-in-the-system.yaml, goals/cal_levels_to_review.yaml, CP-27)
    "public.approval": {"INSERT"},
    # the office corrects a child's programme for next year, with a reason (School-OS F1, ADR 0143); it adds none
    "public.year_programme": {"UPDATE"},
    # the office records a payment, reverses a payment or a charge (a new line, never an edit), marks a cheque cleared or
    # bounced, and confirms a bank line as a payment (School-OS F2, ADR 0144)
    "public.fee_charge": {"INSERT"},
    "public.fee_payment": {"INSERT"},
    "public.fee_cheque_event": {"INSERT"},
    "public.fee_bank_match": {"INSERT"},
    # the office opens a receipt's WhatsApp chat or asks for its email (ADR 0252): a log row, never money
    "public.fee_receipt_send": {"INSERT"},
    "public.parent_link": {
        "INSERT",
        "UPDATE",
    },  # a parent's emailed sign-in link, as password_link (ADR 0145)
    # a parent's WhatsApp sign-in link is spent only through pii.open_wa_link (ADR 0164 item 8): no write here
    "public.parent_request_chat": {"INSERT"},  # the Chatwoot chat a form was posted into (ADR 0147)
    # the office edits the daycare rates and the clubs, and a child joins a club (ADRs 0157, 0159); a place is stopped
    # in two columns, so no table-wide UPDATE shows for club_place. Bookings and claims go through the functions below.
    "public.care_rate": {"INSERT", "UPDATE"},
    "public.club": {"INSERT", "UPDATE"},
    "public.club_session": {"INSERT", "UPDATE"},
    "public.club_place": {"INSERT"},
    # the office keeps the bus routes and their fees (ADR 0272); a child joins or stops only through transport_place_set
    "public.transport_route": {"INSERT", "UPDATE"},
    # the school edits its ticket levels and types in Setup (ADR 0233); a ticket and its story are written by the engine
    # and the two doors below, never by the site
    "public.ticket_level": {"INSERT", "UPDATE"},
    "public.ticket_type": {"INSERT", "UPDATE"},
    # a class's word on a skill is said through `say_taught` (goals/t1-topics-are-operations.yaml), never written
}
# Every function of ours the website calls: signing a paper off, settling one answer, a roll in its order, a name, a
# question by a key it had before it was keyed again (`current_item_key`, the question page, ADR 0053), and the right
# checks a kind still needs, which the `kind_trust` view it reads calls as the website (ADR 0060).
WEB_CALLS = {
    "confirm_results",
    "resolve_result",
    "roll_order",
    "read_child",
    # the parent desk (ADR 0145): a parent's doors take the signed-in parent's id; the office's read who asks
    "raise_request",  # the office raises a ticket for a parent on the family page (ADR 0308)
    "parent_by_email",
    "parent_children",
    "parent_account",
    "parent_family_name",
    "family_name",
    "parent_fee_years",  # the parent's fees one year at a time (live review 17-18 Dec: two years were added up as one)
    "parent_fee_accounts",  # ... and one thing at a time: school fees, transport, daycare, clubs (ADR 0296)
    "parent_requests",
    "file_parent_request",
    "office_requests",
    "answer_parent_request",
    # Tell the school (ADR 0273): the parent's typed form with its files; a form ticket read, its file and its answer
    "file_parent_request_typed",
    "ticket_form",
    "ticket_form_file",
    "ticket_form_answer",
    "parent_ticket_types",
    # the parent desk made WhatsApp first (ADR 0147): a link's phone finds its parent
    "parent_by_phone",
    "wa_link_number_end",  # the last four digits a sign-in link is for, shown before the press (ADR 0164 item 7)
    "open_wa_link",  # spends a WhatsApp sign-in link, returns its parent and their phone (ADR 0164 item 8)
    "my_ticket_classes",  # the classes whose desk chats a member of staff may see (ADR 0147)
    # parent tickets (ADR 0233): the tickets and a story a member of staff may see, and the desk's two changes
    "my_tickets",
    "ticket_story",
    "ticket_set_type",
    "ticket_set_level",
    "ticket_close",  # closes a ticket whose chat left the desk, with a reason (live review 17-18 Dec)
    "ticket_dashboard",  # how the school is doing on tickets, kept to the caller's classes (ADR 0233 item 14)
    "ticket_dashboard_totals",
    "fee_correct_charge",  # the office corrects a fee line: reversal + the same line again (ADR 0158 item 8)
    "fee_agree",  # an agreed fee and its own instalments for a child's year, by someone holding `fee_terms` (ADR 0228)
    "parent_fee_terms",  # a parent reads their own children's agreed fees, never the reason (ADR 0228)
    "parent_joining_form",  # a parent reads their own child's joining form (ADR 0234)
    "parent_joining_form_save",  # a parent saves a part of it or signs it, checked against the school's questions (ADR 0234)
    "joining_form_of",  # staff read a child's joining form, each part by its right, logged (ADR 0234)
    "joining_form_status",  # the office sees who was asked and how far each family got, never answers (ADR 0234)
    "joining_form_ask",  # the office asks a family for the form, or notes it opened their WhatsApp chat (ADR 0234)
    # the school's documents (ADR 0235): the site has no grant on either table; it lists, opens and keeps them only here
    "documents_list",
    "document_versions",
    "document_file",
    "document_add",
    "document_replace",
    "document_set",
    "document_remove",
    # phone alerts (ADR 0237): a person turns alerts on or off on their own device; the engine reads whose devices to alert
    "push_subscribe",
    "push_unsubscribe",
    # check-in (ADR 0239): a person checks in for today; School setup names the school Wi-Fi
    "my_checkin",
    "staff_check_in",
    "school_network_add",
    # what adults see a child do (ADR 0240): the site has no grant on the table; it writes and reads notes only here
    "observation_add",
    "observation_correct",
    "observation_withdraw",
    "observation_close",
    "observations_of",
    # messages to parents (ADR 0243): the site has no write on either table; it drafts, approves and stops only here
    "message_reach",
    "message_draft",
    "message_approve",
    "message_stop",
    "fee_due_steps",  # a family's payments split over its fee years, oldest charge first; reads only (ADR 0161)
    "fee_due_parts",  # the same split with daycare and clubs beside the rest, which the two read; reads only (ADR 0283)
    "fee_lines_left",  # what is left of each of a family's charges, from the same split; reads only (ADR 0283)
    # daycare and payment claims (ADR 0159): one rule each, called by the parent's page and the office's desk alike
    "care_book",
    "club_place_set",  # the office joins a club for a parent who said yes (ADR 0284)
    "parent_book_care",
    "parent_care",  # the parent reads their own children's daycare month (ticket #1135, ADR 0159 items 3, 6)
    "parent_care_status",  # the parent home's light read of that month: no birthday, no log (ticket #1162)
    "parent_week",  # the parent's Timetable tab: their own child's class week (ADR 0192)
    "parent_days",  # the parent's Progress tab: their own child's day marks (ADR 0192)
    "parent_notes",  # the parent's Progress tab: their own child's sent learning notes (ADR 0192)
    "parent_assessment_notes",  # the parent's Progress tab: their own child's signed assessment notes, consent on record (ADR 0196 item 7)
    "parent_notices",  # the parent's Home: notices for their own children's grades (ADR 0193)
    "notice_publish",  # staff with the right `notices` publish a notice (ADR 0193)
    "notice_withdraw",  # ... and withdraw one; the row stays (ADR 0193)
    "notice_families",  # how many families a notice would reach, for the confirm step (ADR 0193)
    "parent_claim_payment",
    "parent_receipts",  # a parent reads their own family's receipts (ADR 0165)
    "parent_pay",  # the parent's Pay page: due lines, where to pay, their claims (ticket #1136, ADR 0169)
    "pay_link_parent",  # the pay link page: a link's hash to its parent, while the switch is on (ADR 0227)
    "pay_link_asks",  # ... and what an invoice's link asks for: a day and one of three words, no person (ADR 0335)
    "parent_statement",  # a parent reads their own family's charges and payments (ADR 0215)
    "payment_claim_decide",
    "fee_payment_add",  # the one way a payment is recorded: a row, and a receipt, for each thing it pays (ADR 0296)
    "fee_service",  # which of the four a charge is, and which of the three a payment for it is: words only, reads nothing (ADR 0296)
    "fee_covers",
    "fee_transfer_amount",  # what came in as one transfer, whichever of its rows asks (ADR 0296)
    "fee_receipt_services",  # what a receipt is for, read from its own lines (ADR 0296)
    # leave and cover (ADR 0167): each rule one door, called by the person's phone and the coordinator's page
    "leave_ask",
    "leave_decide",
    "leave_gaps",
    "cover_name",
    # roles and access (ADR 0174): a person's rights, and the doors that change a role, add one, give or end one
    "my_rights",
    "role_save",
    "role_add",
    "role_give",
    "role_end",
    # the morning register (ADR 0166): the one door that writes it, and the day read with the parents' absence notices
    "register_save",
    "register_day",
    # after-school clubs (ticket #1138, ADR 0170): the parent's read and the one join/stop door, which charges
    "parent_clubs",
    "parent_club",
    # transport and the office's charges (ADR 0272): a child on a route from a month, one line of the fee document added
    # to a child's year, and a child placed in the office's year (2026-27)
    "transport_place_set",
    "fee_add_charge",
    "year_place",
    "care_late_fee",  # the office presses a daycare late fee; the database computes it (ADR 0174 item 1)
    "care_late_fee_due",  # what that press would charge today, shown on the family's page first (ADR 0338); read only
    # a parent's lasting link (ADR 0298): the office takes and cancels it; the sign-in page reads, asks and opens
    "office_page_link",
    "close_page_links",
    "page_link",
    "open_page_link",
    "ask_page_link",
    "page_link_confirmed",
    "office_wa_link",  # the office makes a parent's sign-in link, the hash only, 48 hours (ADR 0175)
    "office_add_birthday",  # the office adds a child's missing birthday, never changes one (ADR 0248 item 1)
    "child_birthday_known",  # the family page asks yes/no, never the date (ADR 0248 item 1)
    "find_children",  # the Families search: children found by name inside the database, each logged (ADR 0143 item 18)
    "result_response",
    "result_part",
    "result_slot",
    "result_order",
    "mistake_name",
    "operation_sign",
    "current_item_key",
    "current_staff",  # who is asking: the website says it with every query (CP-2); the access rules read it (CP-3)
    "fortnight_approve",  # the one yes for a class's fortnight timetable (CP-7); it checks the approving group itself
    "taught_in",  # whether a class has been taught a topic: any of its skills (goals/f1f-taught-per-class.yaml)
    "class_band",  # a class's grade, the one rule every page asks (goals/ux2-one-count-one-thing.yaml)
    "attendance_pct",  # the share of days present, one way of working it out (ADR 0330)
    "school_open_on",  # whether the school is open on a day, by its calendar (ADR 0330)
    "grade_ord",  # a grade's place among the grades, to order and compare by (goals/b0b-grades-from-the-table.yaml)
    "skill_taught_in",  # whether a class has been taught a skill: the one rule (goals/t1-topics-are-operations.yaml)
    "move_child",  # a coordinator's change of a child's grade or class, and its history row (goals/mov_move_a_child.yaml)
    "say_taught",  # a person's word that a class has (or has not) been taught a topic or one skill of it
    "staff_list",  # the staff list as sign-in reads it, before anyone is known to be asking (CP-27 group 4)
    "staff_set_password",  # a person's new password and when it was set: their open sessions end (CP-27 group 4)
    "staff_add",  # a coordinator puts a person on the staff list, with no password yet (CP-27 group 4)
    "checks_to_trust",
    "skill_levels",  # a skill's levels as one object, built from their rows (goals/b1-levels-are-rows.yaml)
    "graph_state_of",  # the graph's one rule for a state, which the `child_level_state` view calls as the website (goals/cal_levels_to_review.yaml)
    "graph_level_window",  # a level's latest answers, which the same view reads (goals/gr1-state-from-recent-evidence.yaml)
    "graph_objective_states",  # a child's state per objective, for the child's map (ADR 0197 item 4)
    # who sees a child's answers and papers, the one rule, and what it is asked of (goals/own_who_sees_answers.yaml)
    "staff_sees",
    "staff_sees_sheet",
    "staff_sees_capture",
    "sheet_subject",
    # who is asking and what their group lets them see: the database's access rules (CP-3)
    "signed_in_staff",
    "my_tenant",
    "my_reach",
    "my_child_grades",  # the grade alone of each child the person may read (ADR 0217): child_now.band for an educator
    "my_ids",
    "my_sections",  # the class labels of the classes a person may see (CP-4)
    "sheet_code_exists",  # a yes or no: is there a paper with this printed code (the paper page's "not found" or "another class's")
    "grade_is_wholly",  # a yes or no, never a child: is every class of a grade among these (the levels page)
    # Work: events, tasks, playbooks and staff chat, and a member of staff's WhatsApp number (ADR 0260)
    "chat_for",
    "playbooks_list",
    "playbook_steps",
    "playbook_save",
    "playbook_step_save",
    "playbook_remove",
    "events_list",
    "event_preview",
    "event_make",
    "event_set",
    # the two feedback loops (ADR 0274): how a lesson went, an event's learnings, the same event before
    "lesson_feedback_save",
    "event_learning_add",
    "event_learning_remove",
    "event_before",
    # the 1:1 log (ADR 0277): who holds one, the people, the list, one in full, what is still open, signing, ticking an action
    "one_to_one_may_hold",
    "one_to_one_people",
    "one_to_one_list",
    "one_to_one_get",
    "one_to_one_open_actions",
    "one_to_one_sign",
    "one_to_one_action_done",
    "lesson_feedback_may",
    # the founders' finance setup (ADR 0281): who may, the read, an entity, a business, a switch
    "finance_may",
    "finance_setup_get",
    "finance_entity_save",
    "finance_business_save",
    "finance_switch_set",
    # the books (ADR 0282): a month by business, its lines, moving one
    "finance_books_get",
    "finance_lines_get",
    "finance_register_get",
    "finance_tag_set",
    # bills and rent, and the profit and loss (ADR 0285)
    "finance_bills_get",
    "finance_bill_add",
    "finance_bill_pay",
    "finance_bill_cancel",
    "finance_entries_get",
    "finance_pnl_get",
    # salaries and the monthly pay run (ADR 0286)
    "finance_pay_get",
    "finance_salary_set",
    "finance_split_set",
    "finance_pay_start",
    "finance_pay_drop",
    "finance_slip_set",
    "finance_pay_close",
    # GST invoices (ADR 0287)
    "finance_gst_get",
    "finance_gst_entity_set",
    "finance_gst_business_set",
    "finance_invoices_issue",
    "finance_invoice_undo",
    # the Tally files (ADR 0288)
    "finance_file_get",
    "finance_file_close",
    "finance_file_bank_set",
    "finance_file_name_set",
    # the bank both ways (ADR 0310): the accounts to upload for, the founders' page, an account, what a line was
    "fee_bank_accounts",
    "finance_bank_get",
    "finance_bank_account_save",
    "finance_bank_settle",
    "finance_bank_spend",
    "finance_bank_kind",
    "finance_bank_undo",
    # the balance sheet (ADR 0311): the sheet, a company's opening balances, the accountant's entries
    "finance_sheet_get",
    "finance_opening_save",
    "finance_entry_add",
    "finance_entry_undo",
    # the vendor list (ADR 0313)
    "finance_vendors_get",
    "finance_vendor_save",
    "tasks_list",
    "task_get",
    "task_add",
    "task_set",
    "task_done",
    "task_seen",
    "tasks_bulk",
    "chats_list",
    "chat_messages",
    "chat_send",
    "chat_read",
    "chat_direct",
    "chat_room",
    "chat_people",
    "chat_since",
    "staff_phone",
    "staff_phone_set",
    "work_open",
    # Work: the assistant (ADR 0264)
    "ask_open",
    "ask_history",
    "ask_log_list",
    "ask_feedback",
    "ask_readable_children",
    "chat_file_add",
    "chat_file",
    # Work reach (ADR 0262): proving a phone, who is reachable, a sheet of numbers, the count on the Work line
    "push_device",
    "push_confirm",
    "staff_reach",
    "staff_numbers_plan",
    "work_badge",
    # staff chat basics (ADR 0261)
    "chat_edit",
    "chat_withdraw",
    "chat_seen",
    "chat_search",
    "chat_mute",
    "chat_voice",
    "chat_heard",
    "on_me",  # On me from the school's records, one door (ADR 0267)
    "duties_list",  # the duty rota and its three doors (ADR 0267)
    "duty_save",
    "duty_end",
}


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _names(conn, sql, *args):
    return [r["name"] for r in conn.execute(sql, args).fetchall()]


def _tables(conn, schema):
    return _names(
        conn,
        "select schemaname || '.' || tablename as name from pg_tables where schemaname = %s order by 1",
        schema,
    )


def _ledgers(conn):
    return _names(
        conn,
        "select distinct t.relnamespace::regnamespace || '.' || t.relname as name from pg_trigger g"
        " join pg_class t on t.oid = g.tgrelid where g.tgfoid = 'internal.forbid_change'::regproc"
        " and g.tgtype & 1 = 0 order by 1",  # a statement's: the whole table (a row's guards some rows, CP-27)
    )


def _can(conn, role, table, what):
    return conn.execute("select has_table_privilege(%s, %s, %s) as ok", (role, table, what)).fetchone()["ok"]


def _functions(conn):
    """{name: signature} for every function of ours in `public` and `pii`."""
    rows = conn.execute(
        "select p.proname as name, p.oid::regprocedure::text as sig from pg_proc p"
        " join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'pii')"
        " and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')"
    ).fetchall()
    return {r["name"]: r["sig"] for r in rows}


def test_neither_service_can_read_a_name_but_through_its_accessor(conn):
    """`pii.child` is out of reach of both: a name is read through `pii.read_child` and a child found by name through
    `pii.find_child`, and each writes who asked to `access_log`."""
    for role in ROLES:
        assert [w for w in ("SELECT", *WRITES) if _can(conn, role, "pii.child", w)] == [], role
        allowed = conn.execute(
            "select has_function_privilege(%s, 'pii.read_child(uuid, text)', 'execute') as ok", (role,)
        ).fetchone()["ok"]
        assert allowed, f"{role} cannot read a name even through the accessor"
    with conn.transaction():
        conn.execute("set local role app_engine")
        with pytest.raises(psycopg.errors.InsufficientPrivilege), conn.transaction():
            conn.execute("select first_name from pii.child limit 1")


def test_no_service_can_change_remove_or_empty_a_ledger_row(conn):
    """An append-only ledger (a table `internal.forbid_change` guards) is read and added to, never changed, removed or
    emptied — by grant, not by its trigger alone. A ledger made later is held the moment its trigger is."""
    ledgers = _ledgers(conn)
    assert {"public.evidence_event", "public.curriculum_proposal", "public.change_log"} <= set(ledgers), (
        ledgers
    )
    for role in ROLES:
        held = [
            f"{t} {w}" for t in ledgers for w in ("UPDATE", "DELETE", "TRUNCATE") if _can(conn, role, t, w)
        ]
        assert held == [], role
    assert all(
        _can(conn, "app_engine", t, "INSERT") and _can(conn, "app_engine", t, "SELECT") for t in ledgers
    )


def test_the_website_writes_only_what_a_person_changes_on_it(conn):
    """The website reads every table of `public`, writes the five a person changes on it, and calls only the functions
    its pages call; the engine writes every table but a ledger's rows, and empties none."""
    for t in _tables(conn, "public"):
        assert _can(conn, "app_web", t, "SELECT"), f"the website cannot read {t}"
        writes = {w for w in WRITES if _can(conn, "app_web", t, w)}
        assert writes == WEB_WRITES.get(t, set()), (t, writes)
        assert not _can(conn, "app_engine", t, "TRUNCATE"), t
    calls = {
        name
        for name, sig in _functions(conn).items()
        if conn.execute("select has_function_privilege('app_web', %s, 'execute') as ok", (sig,)).fetchone()[
            "ok"
        ]
    }
    assert calls == WEB_CALLS


def test_every_row_is_in_sight_of_both_services(conn):
    """Row security is forced on every table; a role no policy names would read none of its rows and write none,
    silently. Every table is in `access_table` (CP-4) and names both services: the engine by `engine_all`, the website
    by `web_rule` (child data, by group) or `web_all` (school-wide). No table carries the old allow-everyone `app_all`."""
    listed = {
        f"{r['schema_name']}.{r['table_name']}": r["data_class"]
        for r in conn.execute("select schema_name, table_name, data_class from access_table").fetchall()
    }
    for t in _tables(conn, "public") + _tables(conn, "pii"):
        schema, name = t.split(".")
        named = {
            r["policyname"]: set(r["roles"])
            for r in conn.execute(
                "select policyname, roles::text[] as roles from pg_policies where schemaname = %s and tablename = %s",
                (schema, name),
            ).fetchall()
        }
        assert t in listed, f"{t} is in no access_table row"
        web = "web_rule" if listed[t] == "child_data" else "web_all"
        assert named.get("engine_all") == {"app_engine"} and named.get(web) == {"app_web"}, t
        assert set(named) == {"service_role_all", "engine_all", web}, (t, set(named))


def test_finding_a_child_by_name_is_logged_like_any_read(conn):
    """The importer finds a child by the first name a paper carries; as the engine's own role, through
    `pii.find_child`, which writes the lookup to `access_log` as a read."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    section, actor = f"ROLES-{uuid.uuid4().hex[:6]}", f"test-{uuid.uuid4().hex[:6]}"
    kid = rows.a_child_in(conn, section, "G2", "1", tenant)
    conn.execute(
        "insert into pii.child (tenant_id, child_id, first_name) values (%s, %s, 'Zoya')", (tenant, kid)
    )
    conn.execute("set local role app_engine")
    assert roster.find(conn, section, "zoya", actor) == kid
    logged = conn.execute(
        "select action from access_log where actor = %s and child_id = %s", (actor, kid)
    ).fetchall()
    assert [r["action"] for r in logged] == ["find_child"]
