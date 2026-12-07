"""A request filed from outside the site (ADR 0145 item 8): the WhatsApp desk will post kind, the parent's phone and the
words to `POST /desk/requests`. Nothing calls it yet. It files through the same database door the parent's page uses,
`pii.file_parent_request`, with channel 'outside'."""

import datetime as dt
import uuid

import psycopg.errors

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
    if kind not in KINDS:
        raise ValueError("not a kind of request")
    parent = db.one(conn, "select pii.parent_by_phone(%s, %s) as id", (tenant, phone))["id"]
    if parent is None:
        raise LookupError("not a parent's number")
    child_id = _the_child(conn, parent, kind, child)
    try:
        with conn.transaction():
            return db.one(
                conn,
                "select pii.file_parent_request(%s, %s, %s, %s, %s, %s, 'outside') as id",
                (parent, child_id, kind, text, first_day, last_day),
            )["id"]
    except psycopg.errors.CheckViolation as no:
        raise ValueError("those dates or words are not right") from no


def _the_child(conn: db.Conn, parent: uuid.UUID, kind: str, name: str | None) -> uuid.UUID | None:
    """The child the request is about: the one named, or an absence's only child, or none for a concern or grievance."""
    nameless = name is None or not name.strip()
    if nameless and kind != "absence":
        return None
    kids = conn.execute("select child_id, first_name from pii.parent_children(%s)", (parent,)).fetchall()
    if nameless:
        if len(kids) != 1:
            raise ValueError("say which child")
        return kids[0]["child_id"]
    assert name is not None
    want = "".join(name.split()).casefold()
    found = [k["child_id"] for k in kids if "".join(k["first_name"].split()).casefold() == want]
    if len(found) != 1:
        raise ValueError("say which child")
    return found[0]
