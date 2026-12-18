"""Live's pulse, once a minute, kept for the health page (17 Dec 2026: educators said pages "sometimes don't load" and
nothing on our side could say when, how slow, or why; the GitHub watch ran about every six hours).

One background thread in the serving engine takes a sample every PULSE_EVERY_S seconds: how long the database takes to
count a few rows, its connections, its longest running statement, the engine jobs running, the engine's own answers of
the last minute (`request_log.drain`) and how long the website's /health takes to answer from here (the database through
the website's own connection, the same road every page takes). One JSON line per sample, one file per UTC day under the
engine's data folder, kept KEEP_DAYS days. Times and counts only: never a query's text, a name or an address.
"""

import datetime as dt
import json
import logging
import os
import statistics
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Iterable
from pathlib import Path
from urllib.parse import urlsplit

from engine.api import request_log
from engine.core import db

log = logging.getLogger("engine.pulse")

PULSE_EVERY_S = 60
KEEP_DAYS = 15
WEB_TIMEOUT_S = 10


def folder() -> Path:
    return db.REPO_ROOT / "data" / "pulse"


def web_url() -> str | None:
    """The website the pulse asks: `PULSE_WEB_URL`, else the origin of `DESK_SIGN_IN_URL` (the console's sign-in, set on
    live by deploy-engine.yml). Read here, not through the parent desk's code, which only its own doors open."""
    own = (os.getenv("PULSE_WEB_URL") or "").strip().rstrip("/")
    if own.startswith(("http://", "https://")):
        return own
    sign_in = urlsplit((os.getenv("DESK_SIGN_IN_URL") or "").strip())
    if sign_in.scheme in ("http", "https") and sign_in.netloc:
        return f"{sign_in.scheme}://{sign_in.netloc}"
    return None


def _web(url: str | None) -> dict:
    if not url:
        return {}
    start = time.perf_counter()
    try:
        with urllib.request.urlopen(f"{url}/health", timeout=WEB_TIMEOUT_S) as r:  # noqa: S310 (our own https site)
            code = r.status
    except urllib.error.HTTPError as e:
        code = e.code
    except Exception:
        code = 0  # no answer in time, or no connection
    return {"web_ms": round((time.perf_counter() - start) * 1000), "web_ok": code == 200}


def _ms(values: list[int], q: float) -> int | None:
    if not values:
        return None
    if len(values) == 1:
        return values[0]
    return round(statistics.quantiles(values, n=100, method="inclusive")[int(q * 100) - 1])


def sample(conn: db.Conn, url: str | None, engine_ms: list[int]) -> dict:
    """One sample of live now."""
    start = time.perf_counter()
    conn.execute("select count(*) from staff").fetchone()
    db_ms = round((time.perf_counter() - start) * 1000)
    c = db.one(
        conn,
        "select count(*) filter (where state = 'active' and pid <> pg_backend_pid()) as active,"
        " count(*) filter (where state like 'idle in transaction%%') as idle_tx,"
        " count(*) filter (where wait_event_type = 'Lock') as waiting,"
        " count(*) as total,"
        " current_setting('max_connections')::int as max,"
        " coalesce(max(extract(epoch from now() - query_start)) filter (where state = 'active'"
        "   and pid <> pg_backend_pid()), 0) as longest_s"
        " from pg_stat_activity where backend_type = 'client backend'",
    )
    jobs = db.one(conn, "select count(*) as n from flow_run where status = 'running'")["n"]
    return {
        "at": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "db_ms": db_ms,
        "active": c["active"],
        "idle_tx": c["idle_tx"],
        "waiting": c["waiting"],
        "conns": c["total"],
        "max_conns": c["max"],
        "longest_s": round(float(c["longest_s"])),
        "jobs": jobs,
        "engine_n": len(engine_ms),
        "engine_p50": _ms(engine_ms, 0.5),
        "engine_p95": _ms(engine_ms, 0.95),
        **_web(url),
    }


def write(line: dict, where: Path | None = None, today: dt.date | None = None) -> None:
    where = where or folder()
    where.mkdir(parents=True, exist_ok=True)
    day = today or dt.datetime.now(dt.UTC).date()
    with open(where / f"{day.isoformat()}.jsonl", "a") as f:
        f.write(json.dumps(line) + "\n")
    for old in where.glob("*.jsonl"):  # the days past KEEP_DAYS go
        try:
            if dt.date.fromisoformat(old.stem) < day - dt.timedelta(days=KEEP_DAYS):
                old.unlink()
        except ValueError:
            pass


def read(hours: int, where: Path | None = None, now: dt.datetime | None = None) -> list[dict]:
    """The samples of the last `hours` hours, oldest first."""
    where = where or folder()
    now = now or dt.datetime.now(dt.UTC)
    since = (now - dt.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
    out: list[dict] = []
    for day in sorted(where.glob("*.jsonl")):
        if day.stem < since[:10]:
            continue
        for raw in day.read_text().splitlines():
            try:
                line = json.loads(raw)
            except ValueError:
                continue  # a line cut short when the engine stopped mid-write
            if line.get("at", "") >= since:
                out.append(line)
    return out


def buckets(samples: Iterable[dict], minutes: int) -> list[dict]:
    """The samples folded into `minutes`-long slots: how many, how many the website failed, and the middle and the
    slowest 5% of each time."""
    slots: dict[str, list[dict]] = {}
    for s in samples:
        t = dt.datetime.strptime(s["at"], "%Y-%m-%dT%H:%M:%SZ")
        start = (
            t - dt.timedelta(minutes=t.minute % minutes, seconds=t.second)
            if minutes < 60
            else t.replace(minute=0, second=0)
        )
        slots.setdefault(start.strftime("%Y-%m-%dT%H:%M:00Z"), []).append(s)
    out = []
    for at, group in sorted(slots.items()):
        web = [s["web_ms"] for s in group if "web_ms" in s]
        dbs = [s["db_ms"] for s in group]
        eng = [s["engine_p95"] for s in group if s.get("engine_p95") is not None]
        out.append(
            {
                "at": at,
                "samples": len(group),
                "web_failed": sum(1 for s in group if s.get("web_ok") is False),
                "web_p50": _ms(web, 0.5),
                "web_p95": _ms(web, 0.95),
                "db_p50": _ms(dbs, 0.5),
                "db_p95": _ms(dbs, 0.95),
                "db_max": max(dbs) if dbs else None,
                "engine_p95": max(eng) if eng else None,
                "engine_calls": sum(s.get("engine_n", 0) for s in group),
                "conns_max": max(s["conns"] for s in group),
                "longest_s": max(s["longest_s"] for s in group),
                "jobs_max": max(s["jobs"] for s in group),
            }
        )
    return out


def once(url: str | None = None) -> dict | None:
    """One sample taken and written; None when the database cannot be asked (the line says so by kind only)."""
    engine_ms = request_log.drain()
    try:
        with db.connect() as conn:
            line = sample(conn, url if url is not None else web_url(), engine_ms)
    except Exception as no:
        line = {
            "at": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "db_ms": None,
            "db_error": type(no).__name__,
            **_web(url if url is not None else web_url()),
        }
    write(line)
    return line


def start() -> Callable[[], None] | None:
    """The pulse's thread → the function that stops it; None where the ticker would not run either (a standby beside a
    serving engine, no database, a test) or PULSE=off."""
    if (
        os.getenv("ENGINE_STANDBY")
        or not os.getenv("DATABASE_URL")
        or os.getenv("PYTEST_CURRENT_TEST")
        or os.getenv("PULSE", "").strip().lower() == "off"
    ):
        return None
    stop = threading.Event()

    def loop() -> None:
        while not stop.wait(PULSE_EVERY_S):
            try:
                once()
            except Exception as no:  # the thread outlives one bad minute
                log.warning("the pulse failed (%s)", type(no).__name__)

    threading.Thread(target=loop, name="pulse", daemon=True).start()
    return stop.set
