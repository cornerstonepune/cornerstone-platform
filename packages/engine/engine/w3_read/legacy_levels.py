"""A level for each old paper's question (Nimish, 10 Dec 2026: "roughly tag" the ~1,000 old-paper questions, 5-10% off is
fine). An old paper (W3, `legacy`) was typed in from the sheet with no level. A straight sum gets the level the bank's rule
gives its numbers (`assess/placing.py`). A word problem, missing number or explanation gets the level the bank's own
questions of that kind most often have in the same skill, at the same size of numbers: the bank's levels of those kinds
follow the skill (a G3 skill's word problems are all Advance, a G2 multiplication skill's spread over four levels).
Every level set here is marked `tags.level_by = 'estimate'` with its rule, so an educator's correction and a report can
tell it apart. `check` scores the rules on half the bank, learnt from the other half.
"""

from collections import Counter, defaultdict

from engine.assess import placing, tags
from engine.assess.items import Item

ESTIMATE = "estimate"
SWITCH = (
    "legacy.estimate_levels"  # a new old paper's questions get a level as they are filed, when this is true
)
# the bank's formats an old question's kind is levelled like
LIKE = {
    "word": ("word_1step",),
    "missing": ("missing_number",),
}  # an explanation: Advance (the bank spreads its own evenly)
BANK = (
    "select fmt, spec, difficulty, skill_set_code as skill, md5(id::text) as h from item"
    " where source = 'generated' and status = 'active' and difficulty is not null and fmt = any(%s)"
)


def by_numbers(op, a, b, where):
    """Easy, Medium, Hard (or Advance) by the bank's rule for this sum; None when no skill holds it."""
    if op not in placing.OPERATIONS or (op == "-" and a < b):
        return None
    t = tags.derive(Item("", "", "", [], "", "bare_sum", False, "", {"a": a, "b": b, "op": op}, []))
    home = placing.place("bare_sum", t, *where[:2])
    return home[1] if home else None


def _size(spec, where):
    return (
        (by_numbers(spec["op"], spec["a"], spec["b"], where) or "-") if {"op", "a", "b"} <= set(spec) else "-"
    )


def table(rows, where):
    """The bank's levels by (kind, skill, size of numbers), (kind, skill) and kind: Counters to take the most common of."""
    kind_of = {f: k for k, fs in LIKE.items() for f in fs}
    t = defaultdict(Counter)
    for r in rows:
        k = kind_of[r["fmt"]]
        for key in ((k, r["skill"], _size(r["spec"], where)), (k, r["skill"]), (k,)):
            t[key][r["difficulty"]] += 1
    return t


def level_of(spec, skill, where, learnt):
    """(level, rule) for one old question: a straight sum by its numbers, any other kind as the bank levels that kind
    in that skill at that size, else in that skill, else anywhere."""
    kind = spec.get("kind", "bare")
    if kind == "bare":
        if {"op", "a", "b"} <= set(spec):
            got = by_numbers(spec["op"], spec["a"], spec["b"], where)
            # a sum no skill holds is past the ladder's top (5 digits): the hardest straight level
            return (got, "numbers") if got else ("Hard", "past_ladder")
        return "Medium", "kind:bare"  # place value, reading a number: no sum to read
    for key, rule in (
        ((kind, skill, _size(spec, where)), "bank:skill+size"),
        ((kind, skill), "bank:skill"),
        ((kind,), "bank:kind"),
    ):
        if learnt.get(key):
            return learnt[key].most_common(1)[0][0], f"{rule}:{kind}"
    return "Advance", f"default:{kind}"


def _where(conn):
    from engine.w3_read.legacy import where_they_go  # legacy files its own questions' levels with level_of

    return where_they_go(conn)


def learn(conn, where):
    return table(conn.execute(BANK, ([f for fs in LIKE.values() for f in fs],)).fetchall(), where)


def plan(conn):
    """Every old question without a level, with the level it would get. Rows: id, band, level, rule."""
    where = _where(conn)
    learnt = learn(conn, where)
    rows = conn.execute(
        "select distinct on (i.id) i.id, i.spec, s.code as skill, coalesce(s.grade, '-') as band from item i"
        " left join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code"
        " where i.source = 'legacy' and i.difficulty is null order by i.id, s.code"
    ).fetchall()
    out = []
    for r in rows:
        level, rule = level_of(r["spec"], r["skill"], where, learnt)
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


def revert(conn):
    """Take every estimated level off again (the switch back): the questions return to no level."""
    return conn.execute(
        "update item set difficulty = null, tags = tags - 'level_by' - 'level_rule', updated_at = now()"
        " where source = 'legacy' and tags->>'level_by' = %s",
        (ESTIMATE,),
    ).rowcount


def check(conn):
    """How often the rules give a bank question the level a person set when it was made: learnt from half the bank,
    scored on the other half. Sums by their numbers, the other kinds by the learnt table. Returns Counter{(fmt, agrees)}."""
    where = _where(conn)
    fmts = ["bare_sum", *[f for fs in LIKE.values() for f in fs]]
    rows = conn.execute(BANK, (fmts,)).fetchall()
    half = lambda r: int(r["h"][0], 16) % 2  # noqa: E731
    learnt = table([r for r in rows if half(r) == 0 and r["fmt"] != "bare_sum"], where)
    kind_of = {"bare_sum": "bare", **{f: k for k, fs in LIKE.items() for f in fs}}
    agree = Counter()
    for r in rows:
        if half(r) != 1 or (r["fmt"] == "bare_sum" and not {"op", "a", "b"} <= set(r["spec"])):
            continue
        got, _ = level_of(r["spec"] | {"kind": kind_of[r["fmt"]]}, r["skill"], where, learnt)
        agree[(r["fmt"], got == r["difficulty"])] += 1
    return agree
