"""Work reach (ADR 0262): a member of staff asks for a test alert on their own phones, and every Work push carries the number
for the app icon. Pushes only: a test never goes by WhatsApp or email. A device, an address or a key is never logged."""

from typing import Any

from engine.core import db
from engine.work import sending
from engine.work.sending import Ways

TEST = {
    "title": "Test alert from Cornerstone",
    "body": "If you can read this, alerts reach this phone. Tap It arrived in the app.",
    "url": "/my-day?show=onme",
    "tag": "work-test",
}


class Refused(Exception):
    def __init__(self, words: str, status: int):
        super().__init__(words)
        self.status = status


def badge_of(conn: db.Conn, tenant: db.Id, staff: Any) -> int:
    """What waits on the person (the number on the Work line and the app icon)."""
    row = conn.execute("select public.work_badge_of(%s, %s) as n", (tenant, staff)).fetchone()
    return int(row["n"] or 0) if row else 0


def devices_for(conn: db.Conn, tenant: db.Id, staff: Any) -> dict[Any, list[dict]]:
    sql = "select staff_id, endpoint, p256dh, auth from staff_push where tenant_id = %s and staff_id = %s order by created_at"
    return {staff: conn.execute(sql, (tenant, staff)).fetchall()}


def test_alert(conn: db.Conn, tenant: db.Id, ways: Ways, staff: Any, eligible: set[Any]) -> dict:
    """A short test to the caller's own devices only → {"devices", "sent"}. Refused when Work is not open to them or push is off."""
    if staff not in eligible:
        raise Refused("Work is not open to you.", 403)
    if ways.push is None or not ways.push.configured:
        raise Refused("Phone alerts are not switched on for the school yet.", 503)
    devices = devices_for(conn, tenant, staff)
    body = {**TEST, "badge": badge_of(conn, tenant, staff)}
    sent = sending.send_push(conn, tenant, ways, staff, devices, body)
    if sent:
        conn.execute(
            "select public.push_test_sent(%s, %s)", (tenant, staff)
        )  # "It arrived" counts for the next 10 minutes
    return {"devices": len(devices[staff]), "sent": sent}
