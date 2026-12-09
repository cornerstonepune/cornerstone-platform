"""The one rule for `--live` (scoreboard checks): read the address in LIVE_DATABASE_URL, never this machine."""

import os
from urllib.parse import urlparse

from engine.core import db

LIVE_ENV = "LIVE_DATABASE_URL"


def url(live: bool, given: str | None) -> str:
    """The database to read. `live`: the address in LIVE_DATABASE_URL, refused (RuntimeError) when it is unset or names
    this machine (127.0.0.1, localhost): a local copy must never pass for live. Else `given`, else DATABASE_URL."""
    if not live:
        return given or db.dsn()
    live_url = os.environ.get(LIVE_ENV, "").strip()
    if not live_url or urlparse(live_url).hostname in ("127.0.0.1", "localhost"):
        raise RuntimeError(
            f"{LIVE_ENV} must name a database that is not this machine: a local copy never passes for live"
        )
    return live_url
