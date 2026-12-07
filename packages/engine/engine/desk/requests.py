"""A request filed from outside the site (ADR 0145 item 8): the WhatsApp desk will post kind, the parent's phone and the
words to `POST /desk/requests`. Nothing calls it yet. It files through the same database door the parent's page uses,
`pii.file_parent_request`, with channel 'outside'."""

import datetime as dt
import uuid

from engine.core import db

KINDS = ("absence", "concern", "grievance")


def file_from_outside(
    conn: db.Conn,
    tenant: db.Id,
    *,
    kind: str,
    phone: str,
    text: str,
    child: str | None = None,
    first_day: dt.date | None = None,
    last_day: dt.date | None = None,
) -> uuid.UUID:
    """Files one request for the parent whose ten-digit number is `phone` → the new request's id.

    - The parent: `select pii.parent_by_phone(tenant, phone)`; none → raise LookupError("not a parent's number").
    - The child: `child` is a first name. A concern or grievance with no name is about no child (None), and reads no
      child: `pii.parent_children` logs a read of each child it returns (`access_log`), so it is called only when a
      child is wanted. Otherwise read the family's children with `select child_id, first_name from
      pii.parent_children(parent)`. A name given: exactly one child whose first name equals it (spaces and case aside),
      else raise ValueError (none, or two). No name, for an absence: the family's only child (else ValueError: "say
      which child").
    - A kind not in KINDS → ValueError.
    - File: `select pii.file_parent_request(parent, child, kind, text, first_day, last_day, 'outside') as id`. The
      database refuses an absence without both days or with the last before the first, and empty words
      (psycopg.errors.CheckViolation): turn that into ValueError, inside a savepoint (`conn.transaction()`) so the
      connection stays usable. Nothing is filed when anything is refused."""
    raise NotImplementedError
