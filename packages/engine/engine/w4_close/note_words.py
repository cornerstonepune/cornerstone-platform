"""The words of an assessment note held to their facts and to the school's way of speaking (ADR 0182, ADR 0196): the
parent report's checks (`parent_check`) plus what the note's own evals found. Each bullet limit is the prompt row's own
schema, so a version is held to what it was asked for."""

import re

from engine.core import db
from engine.w4_close import parent_check

PURPOSE = "assessment_note"
PARTS = ("where_now", "effort_next", "at_home")
# what the school never says of a child, on top of the parent report's list (ADR 0182 item 4)
NOT_SAID = re.compile(r"\b(good|bad) at\b|\blacks?\b|\bthis week\b", re.IGNORECASE)
# ADR 0196: v1's eval (9 Dec) guessed the child was a boy ("He solved", "Let him count"); the facts hold no sex
PRONOUN = re.compile(r"\b(he|she|him|his|her|hers|himself|herself)\b", re.IGNORECASE)
# ADR 0196: v1 sent parents to "counting in tens on a 100-square", a way of teaching the class may not use. A tool or
# method of the classroom is said only where the facts name it (a mistake's `in_class`, the school's own words)
CLASS_TOOL = re.compile(
    r"\b(?:100|hundred) (?:squares?|charts?|grids?|boards?)\b|\bnumber (?:lines?|grids?|tracks?)\b|\bten frames?\b"
    r"|\bbase ten\b|\bdienes\b|\babacus\b|\bbead strings?\b|\bplace value (?:charts?|grids?|mats?|cards?|blocks?)\b"
    r"|\bmulti ?links?\b|\bcuisenaire\b|\bnumicon\b|\bpart whole\b|\bbar models?\b",
    re.IGNORECASE,
)


def _plain(t):
    """Lower case, a hyphen read as a space: "number-line" is the number line the facts may name."""
    return re.sub(r"\s+", " ", t.lower().replace("-", " "))


def rules(conn, version=None):
    """→ (each part's (fewest, most) bullets, the school's subject words): the bullet limits are the prompt row's own
    schema, so a version that allows two at home is held to two; the words let "Maths" be written."""
    # the version asked for, else the active one, else the newest (a prompt not yet made active still has its schema)
    row = conn.execute(
        "select json_schema from prompt where tenant_id = (select id from tenant where slug = %s)"
        " and purpose = %s and subject is null"
        " order by (version = %s::int) desc nulls last, active desc, version desc limit 1",
        (db.tenant_slug(), PURPOSE, version),
    ).fetchone()
    props = row["json_schema"]["properties"] if row else {}
    return (
        {k: (props[k].get("minItems", 1), props[k].get("maxItems")) for k in props if k in PARTS},
        parent_check.subject_words(conn),
    )


def check(f, d, held_to=None):
    """What the bullets say that the facts do not, or that the school does not say; [] when nothing. `held_to` is
    `rules(conn)`: without it the bullets' count and the subject words go unchecked (a bare test of the words)."""
    problems = parent_check.check_bullets(f, d, PARTS, held_to or ({}, ()), NOT_SAID)
    if problems and not all(isinstance(d.get(k), list) for k in PARTS):
        return problems
    # a tool is said only where the school's own words for a mistake give it (`in_class`), as the prompt asks
    known = _plain(" ".join(str(m.get("in_class") or "") for m in f.get("mistakes", [])))
    for t in (t for k in PARTS for t in d[k] if isinstance(t, str)):
        if m := PRONOUN.search(t):
            problems.append(f"{m.group(0)!r} guesses who [child] is: write [child] or they: {t!r}")
        for m in CLASS_TOOL.finditer(_plain(t)):
            if m.group(0) not in known:
                problems.append(f"{m.group(0)!r} is a way of teaching the facts do not give: say none: {t!r}")
    return problems
