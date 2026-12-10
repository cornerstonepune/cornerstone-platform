"""A level for each old paper's question (Nimish, 10 Dec 2026: "roughly tag" the ~1,000 old-paper questions, 5-10% off is
fine). An old paper (W3, `legacy`) was typed in from the sheet with no level. A straight sum gets the level the bank's rule
gives its numbers (`assess/placing.py`); a word problem, missing number or explanation gets the level most of the bank's
questions of that kind have. Every level set here is marked `tags.level_by = 'estimate'` with its rule, so an educator's
correction and a report can tell it apart. `check` scores these rules on bank questions whose level was set when made.
"""

from collections import Counter

from engine.assess import placing, tags
from engine.assess.items import Item

ESTIMATE = "estimate"
# the bank's own level for a question that is not a straight sum: most of its word problems and missing numbers are
# Advance (word_1step 70%, missing_number 75% of the bank's, 10 Dec); a place-value or reading question, Medium
BY_KIND = {"word": "Advance", "missing": "Advance", "text": "Advance", "bare": "Medium"}


def by_numbers(op, a, b, where):
    """Easy, Medium, Hard (or Advance) by the bank's rule for this sum; None when no skill holds it."""
    if op not in placing.OPERATIONS or (op == "-" and a < b):
        return None
    t = tags.derive(Item("", "", "", [], "", "bare_sum", False, "", {"a": a, "b": b, "op": op}, []))
    home = placing.place("bare_sum", t, *where[:2])
    return home[1] if home else None


def level_of(spec, where):
    """(level, rule) for one old question: a straight sum by its numbers, anything else by its kind."""
    kind = spec.get("kind", "bare")
    if kind == "bare" and {"op", "a", "b"} <= set(spec):
        got = by_numbers(spec["op"], spec["a"], spec["b"], where)
        # a sum no skill holds is past the ladder's top (5 digits): the hardest straight level
        return (got, "numbers") if got else ("Hard", "past_ladder")
    return BY_KIND.get(kind, "Medium"), f"kind:{kind}"


def plan(conn):
    """Every old question without a level, with the level it would get. Rows: id, band, level, rule."""
    from engine.w3_read.legacy import where_they_go  # legacy files its own questions' levels with level_of

    where = where_they_go(conn)
    rows = conn.execute(
        "select i.id, i.spec, coalesce(s.grade, '-') as band from item i"
        " left join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code"
        " where i.source = 'legacy' and i.difficulty is null order by i.item_key"
    ).fetchall()
    seen, out = set(), []
    for r in rows:
        if r["id"] in seen:
            continue
        seen.add(r["id"])
        level, rule = level_of(r["spec"], where)
        out.append({"id": r["id"], "band": r["band"], "level": level, "rule": rule})
    return out


def apply(conn, rows):
    """Set each level, marked as an estimate with its rule; a question that has a level already keeps it."""
    n = 0
    for r in rows:
        n += conn.execute(
            "update item set difficulty = %s, tags = tags || jsonb_build_object('level_by', %s::text, 'level_rule', %s::text),"
            " updated_at = now() where id = %s and difficulty is null",
            (r["level"], ESTIMATE, r["rule"], r["id"]),
        ).rowcount
    return n


def check(conn, sample=3000):
    """How often these rules give a bank question the level a person set when it was made: the bank's straight sums
    by their numbers, its word problems and missing numbers by kind. Returns Counter{(fmt, agrees)}."""
    from engine.w3_read.legacy import where_they_go  # legacy files its own questions' levels with level_of

    where = where_they_go(conn)
    kind = {"bare_sum": "bare", "word_1step": "word", "missing_number": "missing"}
    rows = conn.execute(
        "select fmt, spec, difficulty from item where source = 'generated' and status = 'active'"
        " and fmt = any(%s) and spec ? 'a' and spec ? 'b' and spec ? 'op' order by md5(id::text) limit %s",
        (list(kind), sample),
    ).fetchall()
    agree = Counter()
    for r in rows:
        got, _ = level_of(r["spec"] | {"kind": kind[r["fmt"]]}, where)
        agree[(r["fmt"], got == r["difficulty"])] += 1
    return agree
