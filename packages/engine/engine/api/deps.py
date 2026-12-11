"""FastAPI dependencies every route shares: who is calling, and a database connection scoped to
the request. One request is one transaction — every write a route and its idempotency wrapper
make lands together on success, and unwinds together on any error, exactly like `db.connect()`'s
existing commit-on-exit / rollback-on-exception behaviour already used everywhere else."""

import base64
import hashlib
import hmac
import os
import time

from fastapi import Depends, Header, HTTPException
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from engine.core import db, settings
from engine.w2_print import educator_gate

_pool: ConnectionPool | None = None


def require_engine_key(x_engine_key: str | None = Header(None)) -> None:
    """The whole boundary between an unauthenticated caller and the database. A misconfigured
    (unset or empty) ENGINE_KEY must refuse every request, never accept one by an unset header
    matching an unset secret."""
    configured = os.environ.get("ENGINE_KEY")
    if not configured:
        raise HTTPException(status_code=500, detail="ENGINE_KEY is not configured")
    # constant time: a byte-by-byte compare tells a caller how much of a guess was right (code audit, 9 Dec)
    if not x_engine_key or not hmac.compare_digest(x_engine_key.encode(), configured.encode()):
        raise HTTPException(status_code=401, detail="missing or wrong X-Engine-Key")


UPLOAD_LIFE_S = (
    3600  # the longest a token the site signs may live: a class's scan on a slow phone line, with room
)


def require_upload_token(x_upload_token: str = Header("")) -> str:
    """Who is putting a scan in, from the token the site signed for them (apps/web/lib/engine.ts `uploadTicket`, ADR 0092) → their
    email. The browser sends the file straight here, past Vercel's 4.5 MB limit, and must never hold ENGINE_KEY: the
    token is `<email, base64url>.<expiry, ms>.<HMAC-SHA256 of "upload." + both, keyed by ENGINE_KEY>`, so only the
    site can sign one, and it is worth nothing after its hour, and nothing as a key to any other route."""
    configured = os.environ.get("ENGINE_KEY")
    if not configured:
        raise HTTPException(status_code=500, detail="ENGINE_KEY is not configured")
    body, _, mac = x_upload_token.rpartition(".")
    who, _, expiry = body.partition(".")
    want = hmac.new(configured.encode(), f"upload.{body}".encode(), hashlib.sha256).hexdigest()
    if not (who and expiry.isdigit() and hmac.compare_digest(mac, want)):
        raise HTTPException(status_code=401, detail="this page's permission to send a scan is not the site's")
    if not 0 < int(expiry) / 1000 - time.time() <= UPLOAD_LIFE_S:
        raise HTTPException(
            status_code=401, detail="this page's permission to send a scan has run out: reload it"
        )
    return base64.urlsafe_b64decode(who + "=" * (-len(who) % 4)).decode()


def _pool_for(dsn: str) -> ConnectionPool:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(dsn, min_size=1, max_size=8, kwargs={"row_factory": dict_row})
    return _pool


def get_conn():
    """A serverless-style short-lived pool when ENGINE_POOL=1 (behind a real process manager,
    per ADR 0008); a plain connection otherwise (dev, tests) — the same serverless-vs-not split
    `engine/db.py` already makes for the app's own Postgres client. Always `Depends(get_conn, scope="function")`: it
    commits as the route returns, before the answer is sent. FastAPI closes a request-scoped one after sending, and
    the website, reading back what it had just asked for, sometimes read the row before the commit."""
    if os.environ.get("ENGINE_POOL") == "1":
        with _pool_for(db.dsn()).connection() as conn:
            yield conn
    else:
        with db.connect() as conn:
            yield conn


def get_tenant_id(conn=Depends(get_conn, scope="function")) -> str:
    return conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]


def tenant_now() -> str:
    """The tenant, on a connection held only for the question: a route that first takes minutes of upload in (ADR
    0092) must not hold one of the pool's eight connections while a phone sends a class's scan."""
    with db.connect() as conn:
        return get_tenant_id(conn)


REVIEW = "curriculum.review_roles"


def curriculum_reviews(conn, staff) -> bool:
    """Whether `staff` may review the curriculum (keep, edit, send back a draft, answer an offered skill): the educator
    switch is on, or they hold a role `curriculum.review_roles` names (head, coordinator). The review fills the content
    before educators see anything, so it cannot wait for their switch."""
    return educator_gate.switched_on(conn) or educator_gate.holds(conn, staff, REVIEW)


def curriculum_staff(conn, actor: str, *, writes: bool = False):
    """The member of staff behind `actor`, once the gate lets them through: the educator gate (D-076: the switch on, or
    a role `educator.preview_roles` names, who only look) or the review's roles. A route that changes something
    (`writes`) needs the review. The one check every route of the curriculum screens makes first, before any field is
    read, so a refused call learns nothing."""
    sid = db.one(conn, "select public.staff_of_email(%s) as id", (actor,))["id"]
    if sid is None:
        raise HTTPException(status_code=403, detail="This sign-in is not on the staff list.")
    reviews = curriculum_reviews(conn, sid)
    if not (reviews or educator_gate.open_to(conn, sid)):
        raise HTTPException(status_code=403, detail="The curriculum screens are not switched on.")
    if writes and not reviews:
        raise HTTPException(
            status_code=403, detail="The preview only looks: the curriculum screens are not switched on."
        )
    return sid


def studio_staff(conn, actor: str):
    """The member of staff behind `actor` once they hold the `curriculum` right (ADR 0211; every educator,
    coordinator, Curriculum lead and owner, Nimish 2026-12-10): a right of their staff row's role
    or of a role they hold today (the school's date, `settings.school_today`) by an open grant, read from the tables `public.my_rights()` reads
    (not `internal.school_day`: the engine's role may not use schema `internal`). Checked first by
    every Curriculum Studio route, before anything is read, so a refused call learns nothing."""
    sid = db.one(conn, "select public.staff_of_email(%s) as id", (actor,))["id"]
    if sid is None:
        raise HTTPException(status_code=403, detail="This sign-in is not on the staff list.")
    held = conn.execute(
        "select 1 from staff s join role ro on ro.tenant_id = s.tenant_id and (ro.code = s.role_code or exists ("
        "   select from staff_role_grant g where g.staff_id = s.id and g.tenant_id = s.tenant_id and g.role_code = ro.code"
        "   and g.valid_from <= %(d)s and (g.valid_to is null or g.valid_to > %(d)s)))"
        " where s.id = %(s)s and 'curriculum' = any (ro.rights) limit 1",
        {"s": sid, "d": settings.school_today(conn)},
    ).fetchone()
    if held is None:
        raise HTTPException(
            status_code=403, detail="The Curriculum Studio is for those who hold the Curriculum right."
        )
    return sid
