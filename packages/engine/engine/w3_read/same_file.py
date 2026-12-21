"""The same file sent again, under any name, is the file read before (Nimish, 21 Dec 2026). A teacher whose scan left
pages unread sends it again; until now the same bytes under a new name were refused ("nothing is read twice", ADR
0184) and the teacher was stuck. Now the bytes go back under the earlier file's name, so every word a person said on
its pages (`inbox.given`, codes, pages set aside, page order) still stands, and it is read as that file: a copy read
before is not read again (`legacy.import_scan`, same bytes), and only what was not read is tried again."""

import hashlib
from pathlib import Path

from engine.core import db
from engine.w3_read import inbox


def as_before(tenant, path: Path) -> Path:
    """`path`, or — its bytes read before under another name — the earlier file in the inbox, the upload moved onto it
    (the same bytes: nothing is lost). A reading of it still going on is then refused by `inbox.start` as being read."""
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    with db.connect() as conn:
        was = conn.execute(
            f"select {inbox._FILE} as file from flow_run where flow = %s and tenant_id = %s"
            f" and status in ('ok', 'running') and result ->> 'sha256' = %s and {inbox._FILE} <> %s"
            " order by started_at desc limit 1",
            (inbox.FLOW, tenant, sha, path.name),
        ).fetchone()
    if not was:
        return path
    to = inbox.INBOX / Path(was["file"]).name
    path.replace(to)
    return to


def start(tenant, path: Path, actor: str, pages: int) -> tuple[str, Path]:
    """(`inbox.start`'s run, the file it reads): a file refused as read before under another name is started as that
    file, and read as it (`as_before`)."""
    try:
        return inbox.start(tenant, path, actor, pages=pages), path
    except inbox.Refused as no:
        was = as_before(tenant, path) if no.status == 409 else path
        if was == path:
            raise
        return inbox.start(tenant, was, actor, pages=pages), was
