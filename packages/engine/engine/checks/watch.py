"""What is wrong on live now: `engine live watch`, asked every ten minutes by .github/workflows/watch-live.yml from
outside the server, so Nimish hears of a problem from the system and not from an educator
(goals/p2-live-is-watched.yaml).

One line per problem; none is all well. The lines go to an issue on a public repository, so they hold counts, flow
names and page patterns only: never a run's error text (it can carry a child's name), an id, or an address. The
limits are threshold rows.
"""

import os
import time

from engine.checks import rules
from engine.core import db, settings
from engine.w2_print import fortnight_cycle


def nightly_stale(conn: db.Conn, tenant_id: db.Id) -> str | None:
    """The line when the nightly rebuild has stopped (CP-24, audit F1): the newest ok nightly run (`flow_run`, flow
    `graph_nightly`) is older than the `graph.nightly_stale_hours` setting, or there has never been one. None while it
    runs."""
    hours = settings.config(conn, "graph.nightly_stale_hours")
    if hours is None:
        return "the graph.nightly_stale_hours setting is missing, so the nightly rebuild is not watched"
    age = db.one(
        conn,
        "select extract(epoch from now() - max(finished_at)) / 3600 as hours from flow_run"
        " where tenant_id = %s and flow = 'graph_nightly' and status = 'ok'",
        (tenant_id,),
    )["hours"]
    if age is None:
        return f"the nightly rebuild has never run ok (no graph_nightly run; the limit is {int(hours)} hours)"
    if age > int(hours):
        return f"the nightly rebuild last ran ok {int(age)} hours ago, more than {int(hours)} hours"
    return None


def fortnight_steps(conn: db.Conn, tenant_id: db.Id) -> str | None:
    """The line when the school's four fortnight step settings cannot be used or are not in the order freeze, align,
    approve, list_sent (CP-24, audit F9). `step_date` still answers with whatever is set; this is what tells a person
    to look. Settings and counts only, never a name."""
    try:
        days = fortnight_cycle.step_days(conn, tenant_id)
    except fortnight_cycle.CycleError as no:
        return f"the fortnight step settings cannot be read: {no}"
    if fortnight_cycle.out_of_order(days):
        said = ", ".join(f"{s} {days[s]}" for s in fortnight_cycle.STEPS)
        return f"the fortnight steps are not in order freeze, align, approve, list_sent (days before the start: {said})"
    return None


def database_slow(conn: db.Conn, limit: dict[str, float]) -> list[str]:
    """The lines when the database itself is slow (10 Dec 2026: Micro's disk allowance ran out and every page failed for
    half an hour while the watch said nothing): a read of a few rows that should take milliseconds, and the longest
    statement another client has had running. Times and counts only."""
    slow_ms, long_s = limit.get("watch.db_slow_ms", 500), limit.get("watch.long_statement_seconds", 60)
    start = time.perf_counter()
    conn.execute("select count(*) from staff").fetchone()
    took = (time.perf_counter() - start) * 1000
    out = (
        [f"the database took {took:.0f} ms to count a few rows, more than {slow_ms:g} ms"]
        if took > slow_ms
        else []
    )
    long = db.one(
        conn,
        "select count(*) as n, coalesce(max(extract(epoch from now() - query_start)), 0) as s from pg_stat_activity"
        " where state = 'active' and backend_type = 'client backend' and pid <> pg_backend_pid()"
        " and now() - query_start > make_interval(secs => %s)",
        (long_s,),
    )
    if long["n"]:
        out.append(
            f"{long['n']} database statements running longer than {long_s:g} s, the longest {long['s']:.0f} s"
        )
    return out


def problems(conn: db.Conn, free_bytes: int) -> list[str]:
    """Every problem live has now. `free_bytes` is what the server's disk has free."""
    limit = {f"watch.{k}": v for k, v in settings.numbers(conn, "watch.").items()}
    stuck, window, floor = (
        int(limit["watch.stuck_minutes"]),
        int(limit["watch.window_minutes"]),
        limit["watch.disk_free_gb"],
    )
    out = [
        f"{r['flow']} runs still running after {stuck} minutes: {r['n']}"
        for r in conn.execute(
            "select flow, count(*) as n from flow_run where status = 'running'"
            " and started_at < now() - make_interval(mins => %s) group by flow order by flow",
            (stuck,),
        )
    ]
    out += [
        f"{r['flow']} runs failed in the last {window} minutes: {r['n']}"
        for r in conn.execute(
            "select flow, count(*) as n from flow_run where status = 'error'"
            " and finished_at > now() - make_interval(mins => %s) group by flow order by flow",
            (window,),
        )
    ]
    out += [
        f"website errors on {r['route']} in the last {window} minutes: {r['n']}"
        for r in conn.execute(
            "select route, count(*) as n from web_error where created_at > now() - make_interval(mins => %s)"
            " group by route order by route",
            (window,),
        )
    ]
    # a rule live holds otherwise than the migrations make it (goals/l3b-live-says-what-went-wrong.yaml): the first
    # few by name, and how many in all
    drifted = rules.drift(conn)
    out += [f"a database rule is not the migrations': {d}" for d in drifted[:5]]
    if len(drifted) > 5:
        out.append(f"and {len(drifted) - 5} more database rules are not the migrations'")
    if free_bytes < floor * 10**9:
        out.append(f"the server's disk has {free_bytes / 10**9:.1f} GB free, less than {floor:g} GB")
    # A "set your password" email that never left: the sender is not configured in Vercel, or it refused. The rows
    # carry the word alone, never an address or a reason (goals/auth-email-password.yaml), so this line can go to a
    # public issue as the rest do.
    mail_window = int(limit.get("watch.mail_window_minutes", 1440))
    said = {
        "not configured": "mail is not configured, so {n} set-password links of the last {mins} minutes were never sent",
        "failed": "the mail sender refused {n} set-password links of the last {mins} minutes",
        "not recorded": "{n} set-password links of the last {mins} minutes say nothing of their email",
    }
    out += [
        said[r["mail"]].format(n=r["n"], mins=mail_window)
        for r in conn.execute(
            "select coalesce(mail, 'not recorded') as mail, count(*) as n from password_link"
            " where mail is distinct from 'sent' and created_at > now() - make_interval(mins => %s)"
            " group by 1 order by 1",
            (mail_window,),
        )
    ]
    # A note from staff that has not reached GitHub (goals/feed_report_from_the_tool.yaml): bin/sync-reports sends what
    # waits every half hour (ADR 0290), so one still `saved` after two hours means that run is not working; `failed`
    # that GitHub refused. The practice site's own notes wait for the live list, not for GitHub. Counts only, as the rest.
    unsent = {
        r["status"]: r["n"]
        for r in conn.execute(
            "select status, count(*) as n from staff_note where status <> 'sent' and site = 'live'"
            " and created_at < now() - make_interval(mins => %s) group by status",
            (4 * stuck,),
        )
    }
    if unsent.get("saved"):
        out.append(
            f"feedback is not connected to GitHub: {unsent['saved']} notes from staff are saved and wait to be sent"
        )
    if unsent.get("failed"):
        out.append(
            f"GitHub refused {unsent['failed']} notes from staff: they are kept and sent again on the next try"
        )
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    if stale := nightly_stale(conn, tenant):
        out.append(stale)
    if steps := fortnight_steps(conn, tenant):
        out.append(steps)
    out += database_slow(conn, limit)
    if not os.environ.get("TYPESAFE_API_KEY"):  # the engine's own environment: the watch runs inside it
        out.append("Jev's key is missing on the engine: every judgement Jev makes goes to a person")
    return out
