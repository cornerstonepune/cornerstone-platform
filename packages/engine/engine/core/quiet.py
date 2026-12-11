"""Engine jobs yield to the website's pages on live (ADR 0215).

Live is one small database shared by the pages and the engine's batch commands (goal checks, lessons, notes, evals). On
10 Dec 2026 the commands' reads, with the pages', spent the database's disk allowance and every page failed. So before a
command starts, it looks at what the database is already doing (`pg_stat_activity`, held in memory: reading it costs
nothing) and waits while the database is busy: `BUSY_STATEMENTS` or more other statements running, or one running for
longer than `BUSY_SECONDS`. It gives up waiting after `MAX_WAIT_SECONDS` and runs anyway, saying so.
Only a batch command waits (`db.yield_to_pages()`, from the command line), and only for a database on another
machine: a local copy or CI's is never waited on; the engine's web API never waits.
It looks again at most every `RECHECK_SECONDS` while it runs (`Yielding`), not only once at the start: on 11 Dec 2026
an overnight lesson run and a goal check, both started on a quiet database, kept reading while page checks loaded, and
pages failed for ten minutes. Between transactions it waits up to `MAX_WAIT_SECONDS`; inside one it never rolls back
(that would undo the command's work) and waits at most `IN_TRANSACTION_WAIT_SECONDS`, so its locks are not held long.
"""

import sys
import time
from collections.abc import Callable
from typing import cast
from urllib.parse import urlparse

import psycopg
import typer
from psycopg import pq
from psycopg.abc import Params, Query, QueryNoTemplate
from psycopg.rows import DictRow

from engine.core import db

BUSY_STATEMENTS = 3
BUSY_SECONDS = 8
MAX_WAIT_SECONDS = 600
PAUSE_SECONDS = 15
RECHECK_SECONDS = 30
IN_TRANSACTION_WAIT_SECONDS = 120

LOCAL = {"localhost", "127.0.0.1", "::1", ""}

BUSY = """
select count(*) as running, coalesce(max(extract(epoch from now() - query_start)), 0)::float as longest
from pg_stat_activity
where backend_type = 'client backend' and state = 'active' and pid <> pg_backend_pid()"""


def remote(url: str) -> bool:
    """→ whether `url` names a database on another machine (live), not this machine's copy."""
    return (urlparse(url).hostname or "") not in LOCAL


def busy(conn: db.Conn) -> tuple[bool, str]:
    """→ (whether the database is busy now, what it is doing in words)."""
    # inside a transaction the view is a snapshot taken at its first read: read it fresh
    conn.execute("select pg_stat_clear_snapshot()")
    r = db.one(conn, BUSY)
    said = f"{r['running']} other statements running, the longest {r['longest']:.0f} s"
    return r["running"] >= BUSY_STATEMENTS or r["longest"] > BUSY_SECONDS, said


def wait_for_quiet(
    conn: db.Conn, sleep: Callable[[float], None] = time.sleep, clock: Callable[[], float] = time.monotonic
) -> float:
    """Waits on `conn` until its database is not busy, or `MAX_WAIT_SECONDS` have passed. → the seconds waited."""
    start, idle = clock(), conn.info.transaction_status == pq.TransactionStatus.IDLE
    longest = MAX_WAIT_SECONDS if idle else IN_TRANSACTION_WAIT_SECONDS
    while True:
        is_busy, said = busy(conn)
        if idle:
            conn.rollback()  # the check's own transaction, nothing of the command's
        waited = clock() - start
        if not is_busy:
            return waited
        if waited >= longest:
            print(f"database still busy after {waited:.0f} s ({said}); running anyway", file=sys.stderr)
            return waited
        print(f"database busy ({said}); waiting {PAUSE_SECONDS} s so pages keep answering", file=sys.stderr)
        sleep(PAUSE_SECONDS)


class Yielding(psycopg.Connection[DictRow]):
    """A batch command's connection to live: before a statement, if `RECHECK_SECONDS` have passed since it last
    looked, it waits while the database is busy (`wait_for_quiet`). The first statement always looks."""

    _next_look = 0.0
    _looking = False

    def execute(
        self,
        query: Query,
        params: Params | None = None,
        *,
        prepare: bool | None = None,
        binary: bool = False,
    ):
        if not self._looking and time.monotonic() >= self._next_look:
            self._looking = True  # the check's own statements run through here too
            try:
                wait_for_quiet(self)
            finally:
                self._looking, self._next_look = False, time.monotonic() + RECHECK_SECONDS
        return super().execute(cast(QueryNoTemplate, query), params, prepare=prepare, binary=binary)


def register(app: typer.Typer) -> None:
    """The engine's root callback: keeps subcommand mode on (with one command Typer would collapse it to the root), and
    makes every batch command wait while live is busy, except `engine live …`, which must answer at once."""

    @app.callback()
    def main(ctx: typer.Context) -> None:
        if ctx.invoked_subcommand != "live":
            db.yield_to_pages()
