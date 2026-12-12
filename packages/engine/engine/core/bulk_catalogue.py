"""Catalogue items from a spreadsheet (ADR 0220): one row per item, by whoever may set an item's category (a
coordinator and above, `catalogue_category.may_set`). A row names its item by code, else by its name or a word
approved for it (`catalogue.find`). An item that exists gets only its empty fields filled (category, where it is
kept, its price for one unit), each fill a row of the history log; a field that already holds something else is left
as it is and the row says so. A new name becomes a new item through `catalogue.make`, the one door every item comes
in by, and needs a category: typed, or named by the words of its name (`materials.category_words`)."""

from decimal import Decimal, InvalidOperation
from typing import Any

from psycopg import sql

from engine.core import bulk, catalogue, db, history, settings
from engine.core import catalogue_category as category_of
from engine.core import money_rules_words as role_words

HOMES = ("class", "school")
_MOST_PRICE = Decimal(10) ** 7


def price(typed: str) -> Decimal:
    """Rupees for one unit as typed (₹40, Rs 40.50, 1,200) → a number of zero or more, to the paisa."""
    bare = typed.replace("₹", "").replace(",", "").strip()
    bare = bare.removeprefix("Rs.").removeprefix("Rs").removeprefix("rs").strip()
    try:
        got = Decimal(bare)
    except InvalidOperation:
        got = Decimal("NaN")
    if not got.is_finite() or got < 0:
        raise ValueError(f"The price {typed} is not a number of rupees.")
    if got >= _MOST_PRICE:
        raise ValueError(f"The price {typed} is too large to be right: check the number.")
    return got.quantize(Decimal("0.01"))


def home(typed: str) -> str:
    """Where an item is kept: in each class or in the school's store."""
    said = typed.strip().casefold()
    if said not in HOMES:
        raise ValueError(f"kept_in is class or school, not {typed}.")
    return said


def _start(conn: db.Conn, staff_id: str, rows: list[bulk.Row]) -> dict[str, Any]:
    if not category_of.may_set(conn, staff_id):
        role: str = settings.config(conn, category_of.ROLE, "coordinator")
        raise PermissionError(f"Only {role_words.role(role)} or above may upload catalogue items.")
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    return {"staff": staff_id, "tenant": tenant}


def _fill(
    conn: db.Conn, shared: dict[str, Any], item: dict[str, Any], field: str, value: Any, said: str
) -> str:
    """One field of an existing item: filled when empty (→ what was filled), left when it holds something else."""
    have = item[field]
    if have is None:
        conn.execute(
            sql.SQL("update material_item set {} = %s where tenant_id = %s and code = %s").format(
                sql.Identifier(field)
            ),
            (value, shared["tenant"], item["code"]),
        )
        history.keep(
            conn,
            shared["tenant"],
            ("material_item", item["code"], field),
            {field: None},
            {field: str(value)},
            f"staff:{shared['staff']}",
            staff=shared["staff"],
        )
        return f"{said} filled"
    if (Decimal(str(have)) != value) if field == "unit_value" else (have != value):
        return f"{said} left as {'₹' if field == 'unit_value' else ''}{have}"
    return ""


def _item(conn: db.Conn, shared: dict[str, Any], cells: dict[str, str]) -> dict[str, Any] | None:
    if cells["code"]:
        found = conn.execute(
            "select code from material_item where tenant_id = %s and upper(code) = upper(%s)",
            (shared["tenant"], cells["code"]),
        ).fetchone()
        if found is None:
            raise ValueError(
                f"There is no item {cells['code']} in the catalogue: leave code empty to add a new one."
            )
        code: str | None = found["code"]
    else:
        code = catalogue.find(conn, shared["tenant"], cells["name"])
    if code is None:
        return None
    return db.one(
        conn,
        "select code, name, unit, category, home, unit_value from material_item"
        " where tenant_id = %s and code = %s for update",
        (shared["tenant"], code),
    )


def _new(conn: db.Conn, shared: dict[str, Any], cells: dict[str, str]) -> dict[str, Any]:
    category = (
        category_of.check(conn, cells["category"])
        if cells["category"]
        else category_of.named_by_words(conn, cells["name"])
    )
    if category is None:
        raise ValueError(f"{cells['name']} is a new item and needs a category: none of its words name one.")
    made = catalogue.make(conn, shared["tenant"], cells["name"], cells["unit"], shared["staff"], category)
    return db.one(
        conn,
        "select code, name, unit, category, home, unit_value from material_item where tenant_id = %s and code = %s",
        (shared["tenant"], made.code),
    )


def _one(conn: db.Conn, shared: dict[str, Any], row: bulk.Row) -> dict[str, Any]:
    cells = row["cells"]
    kept = home(cells["kept_in"]) if cells["kept_in"] else None
    cost = price(cells["price"]) if cells["price"] else None
    item = _item(conn, shared, cells)
    created = item is None
    if item is None:
        item = _new(conn, shared, cells)
    said: list[str] = []
    if not created:
        if cells["category"]:
            said.append(
                _fill(conn, shared, item, "category", category_of.check(conn, cells["category"]), "category")
            )
        if item["unit"] != cells["unit"]:
            said.append(f"unit left as {item['unit']}")
    if kept:
        said.append(_fill(conn, shared, item, "home", kept, "kept in"))
    if cost is not None:
        said.append(_fill(conn, shared, item, "unit_value", cost, "price"))
    what = [s for s in said if s]
    head = (
        f"Adds {item['name']} ({item['code']}), {item['category']}"
        if created
        else f"{item['name']} ({item['code']})"
    )
    if not created and not what:
        what = ["nothing new"]
    return {"goes": ", ".join([head, *what]), "added": created}


KIND = bulk.Kind(
    name="catalogue",
    columns=("name", "unit", "code", "category", "kept_in", "price"),
    required=("name", "unit"),
    start=_start,
    one=_one,
)
