"""Expense claims from a spreadsheet (ADR 0220): one row per thing paid for, each filed by `money_claims.submit_claim` as
the claim form files it, into the same approval queue. The category may be left out: it is suggested from the vendor and
the note (`expense_category`), shown to the uploader, who keeps or changes it; a row the suggestion is unsure of waits for
the uploader's pick. A row with the date, amount and vendor of a claim already recorded (or of a row above it) waits for
"Load anyway". The approver may still change a claim's category."""

import datetime as dt
import re
from decimal import Decimal, InvalidOperation
from typing import Any

from engine.core import bulk, db, expense_category, money_claims, money_rules_words, settings, staff

FORMS = ("%d-%m-%Y", "%d/%m/%Y", "%d.%m.%Y", "%Y-%m-%d", "%d-%m-%y", "%d/%m/%y", "%d %b %Y", "%d %B %Y")


def day(typed: str) -> dt.date:
    """A date as people type it in India: 03-12-2026, 3/12/26, 2026-12-03, 3 Dec 2026."""
    for f in FORMS:
        try:
            return dt.datetime.strptime(typed.strip(), f).date()
        except ValueError:
            continue
    raise ValueError(f"{typed} is not a date: write it as 03-12-2026.")


def rupees(typed: str) -> Decimal:
    """₹1,200, Rs 1200 and 1200.50 → rupees; refuses what is not more than nothing."""
    bare = re.sub(r"(?i)^(₹|rs\.?|inr)\s*", "", typed.strip()).replace(",", "")
    try:
        got = Decimal(bare).quantize(Decimal("0.01"))
    except InvalidOperation:
        raise ValueError(f"{typed} is not an amount in rupees.") from None
    if got <= 0 or got >= Decimal("1e9"):
        raise ValueError(f"{typed} is not an amount to claim.")
    return got


def _hint(conn: db.Conn, staff_id: str, rows: list[bulk.Row]) -> dict[int, Any]:
    blank = [r for r in rows if not r["cells"]["category"]]
    asked = [{"n": r["row"], "vendor": r["cells"]["vendor"], "note": r["cells"]["note"]} for r in blank]
    return dict(expense_category.suggest(conn, asked)) if asked else {}


def _start(conn: db.Conn, staff_id: str, rows: list[bulk.Row]) -> dict[str, Any]:
    mine = staff.campuses_of(conn, staff_id)
    if not mine:
        raise PermissionError("You act for no campus, so you can't file claims.")
    cats, subs = expense_category.lists(conn)
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    return {
        "staff": staff_id,
        "mine": mine,
        "cats": cats,
        "subs": subs,
        "tenant": tenant,
        "today": settings.school_today(conn),
    }


def _campus(shared: dict[str, Any], typed: str) -> str:
    if typed:
        return next((c for c in shared["mine"] if c.casefold() == typed.casefold()), typed)
    if len(shared["mine"]) > 1:
        raise ValueError(f"Say which campus: you file for {' and '.join(shared['mine'])}.")
    return shared["mine"][0]


def _named(options: list[str], typed: str, what: str) -> str:
    found = next((o for o in options if o.casefold() == typed.strip().casefold()), None)
    if found is None:
        raise ValueError(f"{typed} is not {what}.")
    return found


def _category(shared: dict[str, Any], row: bulk.Row) -> tuple[str | None, str | None, str]:
    """→ (category, sub-category, where it came from: typed, picked, words, model) or (None, None, "") when nothing says."""
    cells, choice, hint = row["cells"], row["choice"], row.get("hint")
    typed, sub, how = cells["category"], cells["subcategory"], "typed"
    if choice.get("category"):
        typed, sub, how = str(choice["category"]), str(choice.get("subcategory") or ""), "picked"
    elif not typed and hint and hint["sure"]:
        typed, sub, how = hint["category"], hint["subcategory"] or "", hint["by"]
    if not typed:
        return None, None, ""
    cat = _named(shared["cats"], typed, "a category of the school")
    return cat, _named(shared["subs"].get(cat, []), sub, f"offered under {cat}") if sub else None, how


def _repeat(conn: db.Conn, shared: dict[str, Any], on: dt.date, amount: Decimal, vendor: str) -> bool:
    return (
        conn.execute(
            "select 1 from expense where tenant_id = %s and spent_on = %s and amount = %s and lower(vendor) = lower(%s)"
            " and status not in ('withdrawn', 'voided') limit 1",
            (shared["tenant"], on, amount, vendor.strip()),
        ).fetchone()
        is not None
    )


def _one(conn: db.Conn, shared: dict[str, Any], row: bulk.Row) -> dict[str, Any]:
    cells = row["cells"]
    hint: dict[str, Any] = row.get("hint") or {}
    on, amount, campus = day(cells["date"]), rupees(cells["amount"]), _campus(shared, cells["campus"])
    cat, sub, how = _category(shared, row)
    shown: dict[str, Any] = {
        "category": cat or hint.get("category"),
        "subcategory": sub if cat else hint.get("subcategory"),
        "options": shared["cats"],
        "subs": shared["subs"],
    }
    paise = f".{int(amount * 100) % 100:02d}" if amount % 1 else ""
    said = (
        f"{money_rules_words.rupees(float(amount // 1))}{paise} to {cells['vendor']} on {on.day} {on:%b %Y}"
    )
    if not row["choice"].get("anyway") and _repeat(conn, shared, on, amount, cells["vendor"]):
        raise bulk.Pending("already", f"A claim of {said} is already recorded.", shown)
    if cat is None:
        why = "Pick the category: the note does not say it clearly enough."
        raise bulk.Pending("choice", why + (f" Suggested: {hint['category']}." if hint else ""), shown)
    money_claims.submit_claim(
        conn,
        shared["staff"],
        amount,
        on,
        cells["vendor"],
        cat,
        campus,
        cells["note"] or None,
        subcategory=sub,
    )
    kind = f"{cat} › {sub}" if sub else cat
    by = " (suggested from the note)" if how in ("words", "model") else ""
    return {**shown, "goes": f"Files a claim of {said}, {kind}{by}, {campus}"}


KIND = bulk.Kind(
    name="expenses",
    columns=("date", "amount", "vendor", "note", "category", "subcategory", "campus"),
    required=("date", "amount", "vendor", "note"),
    start=_start,
    one=_one,
    hint=_hint,
)
