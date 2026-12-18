"""One log line per request, and every unhandled error with where it happened (the 9 Dec audit: 0 of 463 engine files
logged, so a failure on live left no trail but uvicorn's access line).

A line names the route's pattern (`/children/{child_id}`), never the address with its ids, and never a query, a body or an
error's message: those can carry a child's name (CLAUDE.md, names live only in `pii`). An error is logged by its type, its
Postgres code when it has one, and the frames of the stack, which are code, not data. Each request carries an id: the
caller's `X-Request-Id` when it sends one (the website does), else a new one, and the answer returns it, so a page's
error and the engine's line can be matched.
"""

import json
import logging
import threading
import time
import traceback
import uuid

from starlette.types import ASGIApp, Message, Receive, Scope, Send

log = logging.getLogger("engine.request")
HEADER = b"x-request-id"

# the times of the answers since the pulse last asked (`checks.pulse`): the engine's own speed, minute by minute
_times: list[int] = []
_times_lock = threading.Lock()
_TIMES_CAP = 20_000


def drain() -> list[int]:
    """The answers' times in ms since the last drain, and the list emptied."""
    global _times
    with _times_lock:
        out, _times = _times, []
    return out


def _id(scope: Scope) -> str:
    for name, value in scope.get("headers") or ():
        if name == HEADER:
            given = value.decode("latin-1")[:64]
            if given.replace("-", "").isalnum():
                return given
    return uuid.uuid4().hex[:16]


def _route(scope: Scope) -> str:
    route = scope.get("route")
    return getattr(route, "path", None) or "(no route)"


def error_fields(exc: BaseException) -> dict:
    """What may be logged of an error: its type, its Postgres code, and its stack's frames (file, line, function)."""
    frames = [
        f"{f.filename.rsplit('/engine/', 1)[-1]}:{f.lineno} {f.name}"
        for f in traceback.extract_tb(exc.__traceback__)
    ]
    return {"error": type(exc).__name__, "pg_code": getattr(exc, "sqlstate", None), "frames": frames[-8:]}


class RequestLog:
    """ASGI middleware: times each HTTP request and writes one JSON line when it ends."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        rid = _id(scope)
        started = time.perf_counter()
        status = 500

        async def sending(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message.setdefault("headers", [])
                message["headers"] = [*message["headers"], (HEADER, rid.encode("latin-1"))]
            await send(message)

        line = {"rid": rid, "method": scope.get("method")}
        try:
            await self.app(scope, receive, sending)
        except Exception as exc:
            line |= error_fields(exc)
            raise
        finally:
            line |= {
                "route": _route(scope),
                "status": status,
                "ms": round((time.perf_counter() - started) * 1000),
            }
            if line["route"] != "/health" and len(_times) < _TIMES_CAP:
                with _times_lock:
                    _times.append(line["ms"])
            (log.error if status >= 500 else log.info)(json.dumps(line))
