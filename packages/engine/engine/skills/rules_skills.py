"""The code rules of the ten skills (CP-54): what code can check, so the validator is left only what needs reading.

One function per skill, registered under its name (`rules.rule`). The words each reads come from the skill's own
`lists.json`, never from here (CLAUDE.md rule 1). A rule returns the faults it finds, each a sentence a model can act on.
"""

import re
from typing import Any

from engine.skills.lesson_maths import evaluate, wrong_equations
from engine.skills.rules import banned, computes, one_of, rule, too_long

Lists = dict[str, Any]
Data = dict[str, Any]
SIGNALS = [
    "Foundational",
    "Conceptual",
    "Procedural",
    "Application",
    "Stretch",
]  # the school's five (CLAUDE.md)


def _norm(text: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9 ]", " ", (text or "").lower()).split())


def _said(phrase: str, text: str) -> bool:
    """`phrase` is said in `text` when its words come in order, each word of the text beginning with the phrase word's
    first five letters: "multiply" is said by "multiplication", "cost" by "costs", "equal groups" by "equal-group"."""
    want, words = [w[:5] for w in _norm(phrase).split()], _norm(text).split()
    return bool(want) and any(
        all(words[i + j].startswith(w) for j, w in enumerate(want)) for i in range(len(words) - len(want) + 1)
    )


def _same(a: str, b: str) -> float:
    """How alike two objectives are, by the words of what the child does: "The child" opens every one, so it is left out."""
    x, y = (set(_norm(re.sub(r"^\s*the child\b", "", t, flags=re.I)).split()) for t in (a, b))
    return len(x & y) / len(x | y) if x | y else 0.0


def _wording(text: str) -> str:
    """An objective's wording with its case, spacing and last full stop set aside; every script's letters kept."""
    return " ".join((text or "").casefold().split()).rstrip(".")


def _sources_text(inputs: Data) -> str:
    """Everything the writer was given to draw on: the school's wording, its topic and subject, the siblings, the statements."""
    parts = [inputs.get("text", ""), inputs.get("topic", ""), inputs.get("subject", "")]
    parts += inputs.get("siblings", []) + [s.get("text", "") for s in inputs.get("statements", [])]
    return " ".join(parts)


def _invented_range(text: str, inputs: Data) -> list[str]:
    """The numbers of an objective (its range: "numbers to 1000", "for 2 to 5 and 10") that no source it was given has."""
    given = set(re.findall(r"\d+", _sources_text(inputs)))
    return sorted(set(re.findall(r"\d+", text)) - given, key=int)


def _assumed(out: Data) -> bool:
    return out.get("confidence") == "low" and bool(str(out.get("assumption") or "").strip())


def _child_sentence(text: str, lists: Lists) -> list[str]:
    """ "The child" then one verb that can be seen or heard: one the school lists, or any other that is not ruled out
    (a verb of being or having, or a word the school never uses), and none of the banned words anywhere."""
    out: list[str] = []
    m = re.match(r"The child ([\w-]+)", (text or "").strip())
    if not m:
        return ['it must begin "The child" and then one verb']
    verb = m.group(1).lower()
    known = verb in lists["verbs"]
    other = (
        verb.endswith("s") and verb not in lists.get("not_actions", []) and not banned(verb, lists["banned"])
    )
    if not (known or other):
        out.append(f"{m.group(1)!r} is not a verb of something a child does that can be seen or heard")
    out += [f"uses {b!r}, which is never used" for b in banned(text, lists["banned"])]
    return out


@rule("learning-objective")
def learning_objective(lists: Lists, inputs: Data, out: Data) -> list[str]:
    text = out["text"]
    faults = _child_sentence(text, lists) + too_long(text, int(lists["max_words"]))
    seconds = re.findall(r"(?:,| and| then| or)\s+(\w+)", text)
    if any(s.lower() in lists["verbs"] for s in seconds):
        faults.append("two actions: it asks for more than one thing a child does; one action only")
    examples = bool(
        re.search(r"such as|for example|e\.g\.", text)
    )  # an example list is not a list of things to do
    if len(re.findall(r",", text)) > int(lists["max_commas"]) + (
        int(lists.get("example_commas", 0)) if examples else 0
    ):
        faults.append("a list: more than one comma; one action only, no list")
    faults += one_of(out["signal"], SIGNALS, "signal")
    given = {s["code"] for s in inputs.get("statements", [])} | {
        f"sibling:{c}" for c in inputs.get("sibling_codes", [])
    }
    allowed = given | set(lists["named_sources"])
    if out["source"] not in allowed:
        faults.append(f"source {out['source']!r} is not one of the sources you were given: {sorted(allowed)}")
    if inputs.get("rewrite") and out["source_text"] != inputs["text"]:
        faults.append("a rewrite keeps the original wording, unchanged, as source_text")
    for sib in inputs.get("siblings", []):
        if _same(text, sib) >= float(lists["too_alike"]):
            faults.append(f"almost the same as a sibling objective: {sib!r}")
    # The grade's closest objectives, shortlisted by code (lo_source.nearest). Code refuses only the same wording again:
    # any looser measure refuses the school's own distinct objectives ("writes the number 1", "writes the number 2"; two
    # Hindi vowel marks), so whether a near one is a repeat is the reader's, who is shown the list (ADR 0102).
    for near in inputs.get("nearest", []):
        if _wording(text) == _wording(near["text"]):
            faults.append(
                f"a repeat of {near['code']}: {near['text']!r}; write what this line adds, or a different action"
            )
    invented = _invented_range(text, inputs)
    # A range not in any source passes only as an assumption written down (orchestrator, 17 Nov; standing order "nothing
    # empty"). An output that states no confidence (a seed file's row) is not the writer's: its range is read by a person.
    if invented and "confidence" in out and not _assumed(out):
        faults.append(
            f"the range {', '.join(invented)} is in none of the sources you were given: take the range from a source,"
            " or keep it with confidence low and the assumption written in `assumption`"
        )
    return faults


@computes("learning-objective")
def learning_objective_signal(lists: Lists, inputs: Data, out: Data) -> Data:
    """The signal of a verb the school's own reviewed answers always give one signal (`verb_signal`, made from the tune
    half only): code sets it; another verb keeps the writer's."""
    m = re.match(r"The child ([\w-]+)", (out.get("text") or "").strip())
    signal = lists.get("verb_signal", {}).get(m.group(1).lower()) if m else None
    return {**out, "signal": signal} if signal else out


@rule("topic")
def topic(lists: Lists, inputs: Data, out: Data) -> list[str]:
    name = out["topic"].strip()
    faults = too_long(name, int(lists["max_words"]))
    if not name or name.split()[0].lower() in lists["not_first"]:
        faults.append("a topic is a noun phrase: it does not begin with a verb or a question word")
    faults += [
        f"{b!r} makes it a book, a unit or an activity, not a topic"
        for b in banned(name, lists["not_a_topic"])
    ]
    if re.search(r"\d", name):
        faults.append("a topic has no number in it (no unit number, no book number)")
    existing = {t["code"]: t["name"] for t in inputs.get("existing_topics", [])}
    if out.get("reuse") and out["reuse"] not in existing:
        faults.append(f"reuse {out['reuse']!r} is not an existing topic of this subject")
    if not out.get("reuse") and any(_norm(n) == _norm(name) for n in existing.values()):
        faults.append(
            "this topic already exists under the same name: reuse it, so the name is the same across grades"
        )
    return faults


@rule("behaviour")
def behaviour(lists: Lists, inputs: Data, out: Data) -> list[str]:
    text, near = out["text"], out["near_miss"]
    faults = _child_sentence(text, lists)
    for field, what in ((text, "the behaviour"), (near, "the near-miss")):
        faults += [
            f"{what} uses {b!r}: not a child's own act on one occasion"
            for b in banned(field, lists["not_allowed"])
        ]
        faults += [
            f"{what} describes a habit ({b!r}), not one occasion" for b in banned(field, lists["habit"])
        ]
        caps = [w for w in re.findall(r"(?<=[a-z,;] )[A-Z][a-z]+", field) if w not in lists["allowed_caps"]]
        faults += [f"{what} has a capitalised word {c!r}: no other child's name" for c in caps]
    if not near.strip():
        faults.append(
            "a near-miss is needed: what it looks like when the child is nearly there, never a bad child"
        )
    return faults + one_of(out["stage"], inputs["stages"], "stage")


@rule("activity")
def activity(lists: Lists, inputs: Data, out: Data) -> list[str]:
    faults = one_of(out["format"], inputs["teaching_formats"], "format")
    if out["core_lo"] != inputs["lo"]["code"]:
        faults.append("core_lo must be the one learning objective you were given")
    given = {c["code"] for c in inputs.get("character_los", [])}
    extra = [c for c in out["character_los"] if c not in given]
    if extra or len(out["character_los"]) > int(lists["max_character_los"]):
        faults.append(
            f"character_los must come from those given and be at most {lists['max_character_los']}: {extra}"
        )
    faults += one_of(out["grouping"], lists["groupings"], "grouping")
    if not 1 <= out["minutes"] <= int(inputs["minutes_max"]):
        faults.append(f"minutes {out['minutes']} is outside 1 to {inputs['minutes_max']}")
    if not out["steps"] or not out["watch_for"]:
        faults.append("a lesson needs its steps and what the educator watches for")
    shelf = set(inputs["catalogue"])
    faults += [f"material {m!r} is not in the catalogue" for m in out["materials"] if m not in shelf]
    if not inputs.get("screens_allowed", True):
        blob = " ".join([out["title"], *out["steps"], *out["materials"]])
        faults += [f"uses {b!r}: this grade has no screens" for b in banned(blob, lists["screens"])]
    return faults


@rule("rubric")
def rubric(lists: Lists, inputs: Data, out: Data) -> list[str]:
    los = inputs["los"]
    faults: list[str] = []
    if [r["lo_code"] for r in out["rows"]] != [lo["code"] for lo in los]:
        return ["one row for each learning objective, in the order given, and no other"]
    for row, lo in zip(out["rows"], los, strict=True):
        lv = row["levels"]
        wanted = _norm(re.sub(r"^The child ", "", lo["text"]))
        if wanted not in _norm(lv["2"]):
            faults.append(f"{lo['code']}: level 2 must be the objective as written")
        if not banned(lv["1"], lists["support"]):
            faults.append(f"{lo['code']}: level 1 is with support: say what support")
        if not banned(lv["0"], lists["not_yet"]):
            faults.append(f'{lo["code"]}: level 0 is "not yet": say what is not yet seen')
        for n in "0123":
            faults += [
                f"{lo['code']} level {n}: {b!r} labels the child; describe what is seen"
                for b in banned(lv[n], lists["labels"])
            ]
        if len({_norm(lv[n]) for n in "0123"}) < 4:
            faults.append(f"{lo['code']}: four levels, four different descriptions")
    return faults


@rule("materials")
def materials(lists: Lists, inputs: Data, out: Data) -> list[str]:
    faults: list[str] = []
    shelf = {c["name"] for c in inputs["catalogue"]}
    seen: set[str] = set()
    for ln in out["lines"]:
        if ln["item"] not in shelf:
            faults.append(f"{ln['item']!r} is not a name in the catalogue")
        if ln["item"] in seen:
            faults.append(f"{ln['item']!r} is on two lines: one line for each item")
        seen.add(ln["item"])
        faults += one_of(ln["per"], lists["per"], "per") + one_of(ln["kind"], lists["kinds"], "kind")
        if ln["quantity"] <= 0:
            faults.append(f"{ln['item']!r}: the quantity must be more than 0")
    return faults


@rule("question")
def question(lists: Lists, inputs: Data, out: Data) -> list[str]:
    faults = one_of(inputs["difficulty"], lists["difficulties"], "difficulty")
    right = [o for o in out["options"] if o["correct"]]
    if len(right) != 1 or right[0]["text"].strip() != str(inputs["answer"]).strip():
        faults.append("exactly one option is correct, and it is the answer code computed, unchanged")
    known = {m["code"] for m in inputs["misconceptions"]}
    for o in out["options"]:
        if not o["correct"] and o["misconception"] not in known:
            faults.append(f"wrong option {o['text']!r} must name one of the misconceptions you were given")
    if len({o["text"].strip() for o in out["options"]}) != len(out["options"]):
        faults.append("two options are the same")
    if not out["working_space"]:
        faults.append("leave space for working, so blank, wrong and wrong-with-working stay three signals")
    limit = int(lists["max_words"].get(inputs["grade"], lists["max_words"]["default"]))
    faults += too_long(out["stem"], limit)
    faults += [f"uses {b!r}, which is never used" for b in banned(out["stem"], lists["banned"])]
    return faults


PARTS = ("engage", "understand", "connect")


def _remainders(inputs: Data) -> bool:
    return "remainder" in inputs["objective"]["text"].lower()


def _strings(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value]
    items = value.values() if isinstance(value, dict) else value if isinstance(value, list) else []
    return [s for v in items for s in _strings(v)]


@computes("lesson")
def lesson_answers(lists: Lists, inputs: Data, out: Data) -> Data:
    """Every worked example's answer is code's, as text; an expression code cannot work out gets null."""
    rem = _remainders(inputs)
    done = []
    for ex in out.get("worked_examples", []):
        try:
            answer: str | None = evaluate(ex["expr"], rem)
        except ValueError:
            answer = None
        done.append({**ex, "answer": answer})
    return {**out, "worked_examples": done}


def _lesson_shape(lists: Lists, inputs: Data, out: Data) -> list[str]:
    obj = inputs["objective"]["code"]
    faults = one_of(out["engage_kind"], inputs["engage_kinds"], "engage_kind")
    if out["lo_code"] != obj:
        faults.append(f"lo_code {out['lo_code']!r} must be the objective given, {obj!r}")
    if not out["outcome"].startswith(lists["outcome_start"]):
        faults.append(f"outcome must begin {lists['outcome_start']!r}")
    lo, hi = lists["engage_minutes"]
    if not lo <= out["engage"]["minutes"] <= hi:
        faults.append(f"engage takes {out['engage']['minutes']} minutes; {lo} to {hi}")
    for part in PARTS:
        steps = out[part]["steps"]
        if not 1 <= len(steps) <= int(lists["max_steps_per_part"]):
            faults.append(f"{part} has {len(steps)} steps; 1 to {lists['max_steps_per_part']}")
        for s in steps:
            faults += [f"{part} step {s!r}: {f}" for f in too_long(s, int(lists["max_step_words"]))]
    total = sum(out[p]["minutes"] for p in PARTS)
    if out["minutes"] != total:
        faults.append(f"minutes is {out['minutes']} but the three parts add up to {total}")
    if not inputs["minutes_min"] <= out["minutes"] <= inputs["minutes_max"]:
        faults.append(
            f"minutes {out['minutes']} is outside {inputs['minutes_min']} to {inputs['minutes_max']}"
        )
    return faults


def _lesson_book(lists: Lists, inputs: Data, out: Data) -> list[str]:
    faults = []
    for part in ("engage", "understand"):
        faults += [
            f"{part} uses {b!r}: the book and worksheets come only in connect"
            for b in banned(" ".join(out[part]["steps"]), lists["book_words"])
        ]
    if not banned(" ".join(out["connect"]["steps"]), lists["connect_must_name_one_of"]):
        faults.append(
            f"connect must name the book or worksheet used: one of {lists['connect_must_name_one_of']}"
        )
    page = out["connect"]["book_page"].strip()
    if page and page not in inputs.get("book_pages", []):
        faults.append(f"book_page {page!r} is not one given: {inputs.get('book_pages', [])}")
    return faults


def _lesson_sums(inputs: Data, out: Data) -> list[str]:
    rem = _remainders(inputs)
    faults = [
        f"worked example {ex['expr']!r} cannot be worked out exactly: use whole numbers that divide"
        for ex in lesson_answers({}, inputs, out)["worked_examples"]
        if ex["answer"] is None
    ]
    text = [s for p in PARTS for s in out[p]["steps"]] + [out["misconception"]["response"]]
    for t in text:
        faults += [f"{eq!r} in {t!r} is wrong" for eq in wrong_equations(t, rem)]
    return faults


def _lesson_given(lists: Lists, inputs: Data, out: Data) -> list[str]:
    obj = inputs["objective"]["code"]
    before = {b["code"] for b in inputs["before"]}
    faults = []
    if not lists["keywords"][0] <= len(out["keywords"]) <= lists["keywords"][1]:
        faults.append(f"{len(out['keywords'])} keywords; {lists['keywords'][0]} to {lists['keywords'][1]}")
    faults += [
        f"prior {c!r} is not an objective given as just before" for c in out["prior"] if c not in before
    ]
    if len(out["prior"]) > int(lists["max_prior"]):
        faults.append(f"{len(out['prior'])} prior codes; at most {lists['max_prior']}")
    codes = [m["code"] for m in inputs["misconceptions"]] + [lists["new_misconception"]]
    faults += one_of(out["misconception"]["code"], codes, "misconception code")
    shelf = set(inputs["catalogue"]) | {a.lower() for a in lists["always_there"]}
    faults += [
        f"material {m!r} is not in the catalogue"
        for m in out["materials"]
        if m not in shelf and m.lower() not in shelf
    ]
    given = {obj} | {c["code"] for c in inputs["cambridge"]} | before | {a["code"] for a in inputs["after"]}
    given |= set(codes) | {
        k["template"] for k in inputs["question_kinds"]
    }  # the named mistakes and question kinds given
    used = set(out["sources_used"])
    faults += [f"sources_used {c!r} was not given" for c in sorted(used - given)]
    if obj not in used:
        faults.append(f"sources_used must include the objective {obj!r}")
    return faults


def _lesson_words(lists: Lists, out: Data) -> list[str]:
    faults = [
        f"{b!r}: the school says {lists['school_words'][b]!r}"
        for b in banned(" ".join(_strings(out)), list(lists["school_words"]))
    ]
    steps = [s for p in PARTS for s in out[p]["steps"]]
    said = " ".join([*steps, out["outcome"], out["misconception"]["says"], out["misconception"]["response"]])
    faults += [f"{b!r} sets one child against another" for b in banned(said, lists["unfair"])]
    faults += [f'{b!r}: say "the child", never he or she' for b in banned(said, lists["pronouns"])]
    # standard line 9, counted by code once lists.json says `keywords_said` (13 Dec: the checker's most frequent
    # fault, an Opus call for a word search); off until the lesson skill switches to the strict rubric
    if lists.get("keywords_said"):
        spoken = " ".join(steps)
        faults += [f"keyword {k!r} is said in no step" for k in out["keywords"] if not _said(k, spoken)]
    return faults


@rule("lesson")
def lesson(lists: Lists, inputs: Data, out: Data) -> list[str]:
    return (
        _lesson_shape(lists, inputs, out)
        + _lesson_book(lists, inputs, out)
        + _lesson_sums(inputs, out)
        + _lesson_given(lists, inputs, out)
        + _lesson_words(lists, out)
    )
