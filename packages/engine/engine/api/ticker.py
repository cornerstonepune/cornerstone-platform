"""The parent tickets' ticker (ADR 0233 item 8, ADR 0236): one background thread in the serving engine that, every
TICK_EVERY_S seconds, runs the escalation tick and, hourly, gives a ticket to every waiting chat with none. Each step runs
on a connection of its own under one advisory lock, so a second engine or `engine desk tick` by hand never runs beside it."""

import datetime as dt
import logging
import os
import threading
from collections.abc import Callable

from engine.adapters.chatwoot import Chatwoot, ChatwootError
from engine.adapters.mail import Mail
from engine.adapters.meta import Meta
from engine.adapters.own_link import OwnLinks
from engine.adapters.push import Push
from engine.core import db
from engine.desk import escalate, messages, tickets
from engine.work import runner, sending

log = logging.getLogger("engine.desk")

TICK_EVERY_S = 60  # the escalation tick's rhythm (ADR 0233 item 8)
TICK_LOCK = 2320001  # pg_try_advisory_lock key: one engine's tick at a time, whichever process runs it


def tick_once(
    now: dt.datetime | None = None, mail: escalate.Mail | None = None, url: str | None = None
) -> dict[str, int] | None:
    """One escalation tick for the engine's school (`escalate.tick`), on a connection of its own, committed. Another
    process holding the lock (a second engine, `engine desk tick` by hand) → None and nothing done."""
    with db.connect(url) as conn:
        if not db.one(conn, "select pg_try_advisory_lock(%s) as ok", (TICK_LOCK,))["ok"]:
            return None
        try:
            tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            done = escalate.tick(
                conn,
                tenant,
                now or tickets.utc_now(),
                mail or Mail.from_env(),
                escalate.site_url(os.environ),
                Push.from_env(),
            )
            conn.commit()
            return done
        finally:
            conn.rollback()
            conn.execute("select pg_advisory_unlock(%s)", (TICK_LOCK,))
            conn.commit()


ADOPT_EVERY = 60  # ticks between two adoptions of waiting chats with no ticket (an hour at TICK_EVERY_S = 60)


def adopt_once(inbox: tickets.Inbox | None = None, url: str | None = None) -> int | None:
    """Waiting chats with no ticket get one (`tickets.adopt`, ADR 0236), on a connection of its own, committed → how
    many; None when Chatwoot is not set up or another process holds the tick's lock."""
    if inbox is None:
        try:
            inbox = Chatwoot.from_env()
        except ChatwootError:
            return None
    listed = inbox.chats(None, "open")  # fetched before any connection: no transaction waits on Chatwoot
    with db.connect(url) as conn:
        if not db.one(conn, "select pg_try_advisory_lock(%s) as ok", (TICK_LOCK,))["ok"]:
            return None
        try:
            tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            made = tickets.adopt(conn, tenant, inbox, listed=listed)
            conn.commit()
            return made
        finally:
            conn.rollback()
            conn.execute("select pg_advisory_unlock(%s)", (TICK_LOCK,))
            conn.commit()


MESSAGES_LOCK = 2410001  # pg_try_advisory_lock key: one engine sends messages to parents at a time (ADR 0243)


def messages_once(url: str | None = None) -> dict[str, int] | None:
    """One minute of messages to parents (`messages.tick`, ADR 0243) on a connection of its own → its counts; None when
    another process holds the lock."""
    with db.connect(url) as conn:
        if not db.one(conn, "select pg_try_advisory_lock(%s) as ok", (MESSAGES_LOCK,))["ok"]:
            return None
        try:
            tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            done = messages.tick(
                conn,
                tenant,
                Meta.from_env(),
                Mail.from_env(sender_env="PARENT_MAIL_FROM"),
                OwnLinks.from_env(escalate.site_url(os.environ)),
                os.getenv("PARENT_MAIL_REPLY_TO") or None,
            )
            conn.commit()
            return done
        finally:
            conn.rollback()
            conn.execute("select pg_advisory_unlock(%s)", (MESSAGES_LOCK,))
            conn.commit()


WORK_LOCK = (
    2610001  # pg_try_advisory_lock key: one engine nudges staff about their work at a time (ADR 0260 item 8)
)


def work_once(
    now: dt.datetime | None = None, ways: sending.Ways | None = None, url: str | None = None
) -> dict[str, int] | None:
    """One minute of Work nudges (`runner.run`: urgent and late tasks, the morning note; `runner.run_chat`: new chat
    messages) on a connection of its own → their counts; None when another process holds the lock. What a nudge sends
    through (push, email, WhatsApp) is `ways`, the environment's own when none is given."""
    with db.connect(url) as conn:
        if not db.one(conn, "select pg_try_advisory_lock(%s) as ok", (WORK_LOCK,))["ok"]:
            return None
        try:
            tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            at = now or tickets.utc_now()
            ways = ways or sending.Ways(
                Push.from_env(), Mail.from_env(), Meta.from_env(), sending.site_url(os.environ)
            )
            done = runner.run(conn, tenant, at, ways)
            done["chat"] = runner.run_chat(conn, tenant, at, ways)
            conn.commit()
            return done
        finally:
            conn.rollback()
            conn.execute("select pg_advisory_unlock(%s)", (WORK_LOCK,))
            conn.commit()


def start_ticker() -> Callable[[], None] | None:
    """Starts the one background thread that runs `tick_once` every TICK_EVERY_S seconds → the function that stops it, or
    None when no thread is started: the standby a deploy starts beside a serving engine (ENGINE_STANDBY), no DATABASE_URL,
    a test running (pytest sets PYTEST_CURRENT_TEST, and a thread ticking in a test database is nobody's wish) or
    TICKET_TICK=off. A failed tick is said on the log by its kind only and the next one tries again."""
    off = os.getenv("TICKET_TICK", "").strip().lower() == "off"
    if (
        os.getenv("ENGINE_STANDBY")
        or not os.getenv("DATABASE_URL")
        or os.getenv("PYTEST_CURRENT_TEST")
        or off
    ):
        return None
    stop = threading.Event()

    def loop() -> None:
        n = 0
        while not stop.wait(TICK_EVERY_S):
            if n % ADOPT_EVERY == 0:  # the first minute, then hourly: a chat waiting with no ticket gets one
                try:
                    adopt_once()
                except Exception as no:
                    log.warning("adopting waiting chats failed (%s)", type(no).__name__)
            n += 1
            try:
                tick_once()
            except Exception as no:  # the thread must outlive one bad minute
                log.warning("the ticket tick failed (%s)", type(no).__name__)
            try:
                messages_once()
            except Exception as no:
                log.warning("sending messages to parents failed (%s)", type(no).__name__)
            try:
                work_once()
            except Exception as no:
                log.warning("Work nudges failed (%s)", type(no).__name__)

    threading.Thread(target=loop, name="ticket-tick", daemon=True).start()
    return stop.set
