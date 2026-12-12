"""A stock count from a spreadsheet (ADR 0220): one row per item, saved as a count of one line by `stock.count`, so
every rule of a count holds (a first count needs no reason, a difference beyond the tolerance needs one), and a
minimum by `stock.set_minimum`. The item is its catalogue code or its name (or a word approved for it). The campus
may be left out by a person who keeps one store; an item counted twice at one campus in a file is refused."""

from typing import Any

from engine.core import bulk, catalogue, db, stock
from engine.core import stock_words as words


def item_code(conn: db.Conn, tenant: Any, typed: str) -> str:
    """The catalogue code `typed` names: the code itself, else the item with that name or an approved word for it."""
    by_code = conn.execute(
        "select code from material_item where tenant_id = %s and upper(code) = upper(%s)", (tenant, typed)
    ).fetchone()
    found = by_code["code"] if by_code else catalogue.find(conn, tenant, typed)
    if found is None:
        raise ValueError(f"No item called {typed} in the catalogue: add it there first.")
    return found


def _start(conn: db.Conn, staff_id: str, rows: list[bulk.Row]) -> dict[str, Any]:
    mine = stock.keeps(conn, staff_id)
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    return {"staff": staff_id, "mine": mine, "tenant": tenant, "seen": set[tuple[str, str]]()}


def _campus(shared: dict[str, Any], typed: str) -> str:
    if typed:
        named = next((c for c in shared["mine"] if c.casefold() == typed.casefold()), typed)
        return named
    if len(shared["mine"]) > 1:
        raise ValueError(f"Say which campus: you keep the stores of {' and '.join(shared['mine'])}.")
    return shared["mine"][0]


def _one(conn: db.Conn, shared: dict[str, Any], row: bulk.Row) -> dict[str, Any]:
    cells = row["cells"]
    campus = _campus(shared, cells["campus"])
    code = item_code(conn, shared["tenant"], cells["item"])
    if (campus, code) in shared["seen"]:
        raise ValueError(f"{cells['item']} is counted twice at {campus} in this file.")
    line = {"material_code": code, "counted": cells["quantity"], "reason": cells["reason"] or None}
    try:
        got = stock.count(conn, shared["staff"], campus, [line])[0]
    except ValueError as no:
        raise ValueError(str(no).removeprefix("Nothing was saved. ")) from no
    goes = f"Counts {words.said(got['counted'])} {got['item']} ({code}) at {campus}"
    if cells["minimum"]:
        stock.set_minimum(conn, shared["staff"], campus, code, cells["minimum"])
        goes += f", minimum {words.said(stock.quantity(cells['minimum'], 'The minimum', zero_ok=True))}"
    shared["seen"].add((campus, code))
    return {"goes": goes}


KIND = bulk.Kind(
    name="stock",
    columns=("item", "quantity", "campus", "minimum", "reason"),
    required=("item", "quantity"),
    start=_start,
    one=_one,
)
