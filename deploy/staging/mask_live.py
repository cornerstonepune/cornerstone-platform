"""Mask a copy of live for staging and the pull request walk (ADR 0276). Runs on the runner's copy only, never on live.

Default: every word is scrambled. Live's rows keep their shape, counts and lengths; what is kept is listed, not what goes.
1. People (`pii`): every name becomes an invented one of the same word lengths, every email p<n>@example.test, every phone
   55555xxxxx, a birthday moves within its month. The same value gets the same mask everywhere (a family's rows still match).
2. Every other text, in every schema but Postgres's own: scrambled letter for letter (length, spaces, lines, punctuation,
   UUIDs and dates kept), in text, text[] and jsonb alike (jsonb leaf by leaf; long numbers re-drawn, birth dates moved).
   Kept as they are: the school's own content (CONTENT: curriculum, bank, lessons, settings), a question's key, and codes: a column a key or
   a list check holds, or whose every value is a short code from a set of at most 40 that holds no name word.
3. Files (every bytea) become one grey pixel; hashes, secrets and tokens are emptied; sign-in and access logs truncated.
4. The check, which knows nothing of 1 to 3: every column of every type, cast to text, in every table outside the school's
   content, is searched for every name word of live's people (4+ letters, any script, also inside run-together words of 6+),
   and every table for live's emails and phones (the last 10 digits of any number). One hit and this exits 1, naming only
   table and column, before anything is dumped. Errors print their kind and code only: never a row.
    DATABASE_URL=<the runner's copy> uv run --project packages/engine python deploy/staging/mask_live.py"""

import json
import os
import random
import re
import sys
from collections import Counter

import psycopg
from psycopg.rows import dict_row

URL = os.environ["DATABASE_URL"]
if not re.search(r"@(127\.0\.0\.1|localhost)[:/]", URL):
    sys.exit(
        "mask_live.py masks the runner's own copy only: DATABASE_URL must be 127.0.0.1 or localhost"
    )

R = random.Random()  # a fresh mask each run: nothing to reverse
GREY = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108000000003a7e9b55"
    "0000000a4944415478da63680000008200814f3f4b4c0000000049454e44ae426082"
)
SYSTEM = "('pg_catalog', 'information_schema', 'pg_toast', 'supabase_migrations')"
# The school's own content: curriculum, bank, lessons, settings, fees' rules. No row is about a person, so its words are
# kept (a question's "Riya has 5 apples" is not a child's record); live's emails and phones are still masked and checked.
CONTENT = re.compile(
    r"^(academic_year|access_(group|kind|reach|role_group|table)|activity(_material|_objective|_part_source|_skill)?|child_state|data_register|"
    r"approval_(kind|state)|assessment_name|blueprint|campus|case_dimension|club(_session)?|config|curriculum_\w+|"
    r"difficulty|domain|evidence_(kind|scale)|fee_(band|band_grade|head|plan|example)|framework(_statement)?|grade|"
    r"item(_objective_tag|_registry_skill|_key_change)?|learning_objective(_skill)?|lesson|level_rule|link_(status|strength)|"
    r"material_(alias|item|unit_conversion)|milestone|misconception|objective_(link|statement)|observation_(entry_mode|"
    r"outcome|route)|passage|period|playbook(_step)?|programme_word|prompt(_sheet)?|question_(format|objective|type)|"
    r"registry_skill|report_item|role|rubric|rung|school_class|sheet_template|skill(_\w+)?|state_colour|"
    r"subject|english_sample(_edit|_wrong)?|maths_sample|gold(_finding)?|"
    r"taxonomy_case|tenant|threshold|ticket_(level|type)|timetable_(block|limit|slot)|topic|trait|"
    r"validation_(rule|stage))$"
)
# Inside content, a column that records a person or their words is masked and hunted all the same, and a table that names a
# child, a member of staff or a family is never content.
PERSONAL_COL = re.compile(r"(_by|_who|note|notes|comment|reason|remark|feedback|email|phone|mobile)$|^(by|who)$")
PERSON_KEY = re.compile(r"(^|_)(child|staff|parent|family|person|educator|teacher|student)_id$")
EMPTIED = (
    "access_log",
    "password_link",
    "password_ask",
    "sign_in_failure",
    "staff_push",
    "staff_note",  # and its screenshots: read on live, brought back by bin/sync-reports (ADR 0290)
    "parent_link",
)
LETTERS = r"[^\W\d_]"
# a person's name, as a pii column is named (not a file's, a class's or a document's)
NAME_COL = re.compile(
    r"(^|_)name$|^(first|last|full|display|middle|given|family|sur)_?name"
)
NOT_NAME_TABLE = re.compile(r"file|document|class|club|route|campus|type|kind")
# words a staff "name" holds that are not a person's (the layout robot, role words): masked all the same, not hunted
NOT_NAMES = set(
    "robot layout check test demo admin office school cornerstone gurukul neev educator coordinator owner family mother "
    "father guardian parent teacher sir madam mrs miss the and for founder head principal accounts staff".split()
)
CODE = re.compile(r"[A-Za-z0-9_.:/+-]{1,40}")
LABEL = re.compile(r"[A-Za-z0-9_.:/+()& -]{1,40}")
DATE_SHAPE = re.compile(r"\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}")  # 12/03/2015, 2015-03-12: never a code, and moved when kept


def code_shaped(x: str) -> bool:
    return bool(CODE.fullmatch(x)) and not DATE_SHAPE.search(x) and not re.search(r"\d{7}", x)
KEEP_TOKEN = re.compile(
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"  # a row's id
    r"|\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?"  # a date or time: its day moves
)


def kept(token: str) -> str:
    """A row's id as it is; a date keeps its year, month and time and takes another day (a birthday in a note is not kept)."""
    if re.match(r"\d{4}-\d{2}-\d{2}", token):
        return token[:8] + f"{R.randint(1, 28):02d}" + token[10:]
    return token
AT = [""]  # the column being masked, for an error's line (a column's name, never a value)
AVOID: list[
    re.Pattern
] = []  # the real name words, once known: a scramble or a fake name never spells one


def name_pattern(names: set[str]) -> re.Pattern | None:
    """Live's name words as the check hunts them: 4 or 5 letters as a whole word, 6 or more anywhere (SaiShreenidhi,
    venkat_family.csv). The scramble avoids the same pattern, so a mask never trips the check by chance."""
    short = sorted((w for w in names if 4 <= len(w) < 6), key=len, reverse=True)
    long_ = sorted((w for w in names if len(w) >= 6), key=len, reverse=True)
    pats = []
    if short:
        pats.append(
            rf"(?<!{LETTERS})(?:" + "|".join(map(re.escape, short)) + rf")(?!{LETTERS})"
        )
    if long_:
        pats.append("(?:" + "|".join(map(re.escape, long_)) + ")")
    return re.compile("|".join(pats), re.I) if pats else None


def words_of(v: str) -> set[str]:
    return {
        w.lower() for w in re.findall(LETTERS + "{3,}", v) if w.lower() not in NOT_NAMES
    }


def _scramble(s: str) -> str:
    out = []
    for ch in s:
        if "a" <= ch <= "z":
            out.append(chr(R.randint(97, 122)))
        elif "A" <= ch <= "Z":
            out.append(chr(R.randint(65, 90)))
        elif ch.isdigit():
            out.append(str(R.randint(0, 9)))
        elif (
            ch.isalpha()
        ):  # Devanagari and every other script: a latin letter in its place
            out.append(chr(R.randint(97, 122)))
        else:
            out.append(ch)
    return "".join(out)


def scramble(s: str) -> str:
    """Letters to random letters, digits to random digits; spaces, lines, punctuation, ids and dates stay."""
    parts, last = [], 0
    for m in KEEP_TOKEN.finditer(s):
        parts += [_scramble(s[last : m.start()]), kept(m.group())]
        last = m.end()
    out = "".join(parts) + _scramble(s[last:])
    for _ in range(1000):
        hit = AVOID[0].search(out) if AVOID else None
        if not hit:
            break
        out = out[: hit.start()] + _scramble(hit.group()) + out[hit.end() :]
    return out


SOUNDS = "ka ra vi sha na ma ta ya la ni dha ksha pra sa ru vee an ish ga jo de ha pa mi bha vya tri".split()


def fake_name(like: str, real: set[str]) -> str:
    """An invented name, word for word as long as `like` (any script; spaces, hyphens and brackets kept), of syllables
    and never a word of a real person's name, so the check can tell a mask from a leak."""

    def word(m: re.Match) -> str:
        n = len(m.group())
        for _ in range(200):
            w = ""
            while len(w) < n:
                w += R.choice(SOUNDS)
            w = (
                w[:n].capitalize()
                if m.group()[:1].isupper() or not m.group()[:1].isascii()
                else w[:n]
            )
            if w.lower() not in real and not (AVOID and AVOID[0].search(w)):
                return w
        return "x" * n

    return re.sub(LETTERS + "+", word, like)


def columns(conn) -> list[dict]:
    return conn.execute(
        "select c.table_schema as s, c.table_name as t, c.column_name as c, c.data_type as d, c.udt_name as u,"
        " c.is_nullable = 'YES' as n, c.is_generated = 'ALWAYS' as g"
        " from information_schema.columns c join information_schema.tables t using (table_schema, table_name)"
        f" where t.table_type = 'BASE TABLE' and c.table_schema not in {SYSTEM} and c.table_schema not like 'pg\\_%%'"
        " order by 1, 2, 3"
    ).fetchall()


def q(c: dict) -> str:
    return f'"{c["s"]}"."{c["t"]}"'


def rows(conn, col: dict):
    return conn.execute(
        f'select ctid, "{col["c"]}" as v from {q(col)} where "{col["c"]}" is not null'
    ).fetchall()


TEXT = ("text", "character varying", "character")
TEXTS = ("_text", "_varchar", "_bpchar")


def content_test(cols: list[dict]):
    """The school's own content: a CONTENT table that names no person, and a column of it that records no one."""
    about_people = {(c["s"], c["t"]) for c in cols if PERSON_KEY.search(c["c"])}

    def is_content(col: dict) -> bool:
        return (
            col["s"] == "public"
            and bool(CONTENT.match(col["t"]))
            and (col["s"], col["t"]) not in about_people
            and not PERSONAL_COL.search(col["c"])
        )

    return is_content


def mask(conn) -> tuple[set[str], set[str], set[str], set[str]]:
    cols = columns(conn)
    is_content = content_test(cols)
    pii_text = [c for c in cols if c["s"] == "pii" and c["d"] in TEXT]
    # codes: a key; or a column every one of whose values a CHECK on it spells out as a literal (`kind in ('a', 'b')`, or a
    # rule over several columns such as eval_case's kind/source): a value the schema itself lists is no one's words
    coded = {
        (r["s"], r["t"], r["c"])
        for r in conn.execute(
            "select n.nspname as s, t.relname as t, a.attname as c from pg_constraint k"
            " join pg_class t on t.oid = k.conrelid join pg_namespace n on n.oid = t.relnamespace"
            " join pg_attribute a on a.attrelid = t.oid and a.attnum = any (k.conkey) where k.contype = 'f'"
        )
    }
    listed: dict[tuple, set[str]] = {}
    for r in conn.execute(
        "select n.nspname as s, t.relname as t, a.attname as c, pg_get_constraintdef(k.oid) as d from pg_constraint k"
        " join pg_class t on t.oid = k.conrelid join pg_namespace n on n.oid = t.relnamespace"
        " join pg_attribute a on a.attrelid = t.oid and a.attnum = any (k.conkey) where k.contype = 'c'"
    ):
        listed.setdefault((r["s"], r["t"], r["c"]), set()).update(re.findall(r"'((?:[^']|'')*)'", r["d"]))
    for (sch, t, c), lits in listed.items():
        if not lits or not any(x["s"] == sch and x["t"] == t and x["c"] == c and x["d"] in TEXT for x in cols):
            continue
        values = [
            v["v"]
            for v in conn.execute(f'select distinct "{c}"::text as v from "{sch}"."{t}" where "{c}" is not null limit 201')
        ]
        if len(values) <= 200 and all(v in lits for v in values):
            coded.add((sch, t, c))
    # the school's own words (in its checks and its content) are not taken for a person's, however a staff row is named
    # ("Maths Teacher"): every value would otherwise read as a name and codes like `maths` be scrambled
    vocab: set[str] = set()
    for lits in listed.values():
        for x in lits:
            vocab |= words_of(x)

    # 1. people
    masks: dict[str, str] = {}
    names: set[str] = set()

    def is_name(c: dict) -> bool:
        return (
            bool(NAME_COL.search(c["c"]))
            and not NOT_NAME_TABLE.search(c["t"])
            and "email" not in c["c"]
        )

    full: set[str] = set()  # whole names of two words or more: hunted even in the school's content
    for col in filter(is_name, pii_text):
        for r in rows(conn, col):
            names |= words_of(r["v"])
            if len(w := words_of(r["v"])) >= 2:
                full.add(" ".join(re.findall(LETTERS + "+", r["v"].lower())))
    for c in cols:
        if is_content(c) and c["d"] in TEXT:
            for r in conn.execute(f'select distinct "{c["c"]}" as v from {q(c)} where "{c["c"]}" is not null limit 20000'):
                vocab |= words_of(r["v"])
    names -= vocab
    if pattern := name_pattern(names):
        AVOID.append(pattern)
    phones: set[str] = set()
    emails: set[str] = set()
    n = 0
    for col in pii_text:
        if "email" in col["c"]:
            kind = "email"
        elif re.search(r"phone|mobile|whatsapp|(^|_)wa(_|$)", col["c"]):
            kind = "phone"
        elif is_name(col):
            kind = "name"
        else:
            continue
        for r in rows(conn, col):
            v = r["v"]
            if not v.strip() or v in masks:
                continue
            n += 1
            if kind == "email":
                masks[v] = f"p{n}@example.test"
                emails.add(v.strip().lower())
            elif kind == "phone":
                masks[v] = f"55555{n % 100000:05d}"
                digits = re.sub(r"\D", "", v)
                if len(digits) >= 10:
                    phones.add(digits[-10:])
            else:
                masks[v] = fake_name(v, names)
    masks.update({k.lower(): m for k, m in list(masks.items()) if "@" in k})
    print(
        f"people: {n} values masked; {len(names)} name words, {len(emails)} emails, {len(phones)} phones to keep out"
    )
    has_name = AVOID[0] if AVOID else None

    # a question's key is content wherever it is written: scrambled in a proposal about the question (curriculum_proposal names
    # a member of staff, so it is not content), its link led to a page that is not there (the walk of 28 Dec 2026)
    questions = {
        r["k"]
        for r in conn.execute("select item_key as k from public.item")
        if not (has_name and has_name.search(r["k"]))
    }

    def text(v: str, keep: bool, lits: frozenset = frozenset()) -> str:
        if v in masks:
            return masks[v]
        if v.lower() in masks:
            return masks[v.lower()]
        # a value the column's own check spells out (eval_case: source in ('pedagogy_review', …) for one kind of row)
        if keep or v in lits or v in questions:
            return v
        # JSON kept as text (a page reads it back with ::jsonb): masked leaf by leaf, so it still parses (first run, 21 Dec:
        # a scrambled "02" broke /children)
        if v[:1] in "{[":
            try:
                return json.dumps(leaf(json.loads(v)), ensure_ascii=False)
            except ValueError:
                pass
        return scramble(v)

    def leaf(x, key: str = "", keep: bool = False):
        if isinstance(x, list):
            return [leaf(y, key, keep) for y in x]
        if isinstance(x, dict):  # a key that is not code-shaped (words someone typed) is scrambled like a value
            return {
                (k if keep or (code_shaped(k) and not (has_name and has_name.search(k))) else scramble(k)): leaf(y, k, keep)
                for k, y in x.items()
            }
        if isinstance(x, str):
            if got := masks.get(x) or masks.get(x.lower()):
                return got
            if keep:
                return x
            if re.search(r"birth|born|dob", key, re.I) and re.fullmatch(
                r"\d{4}-\d{2}-\d{2}", x
            ):
                return x[:8] + f"{R.randint(1, 28):02d}"
            code = code_shaped(x) and not (has_name and has_name.search(x))
            return x if code else scramble(x)
        if (
            not keep
            and isinstance(x, int)
            and not isinstance(x, bool)
            and abs(x) >= 1_000_000
        ):
            digits = len(str(abs(x)))
            return R.randint(10 ** (digits - 1), 10**digits - 1)
        return x

    def a_code(col: dict) -> bool:
        """Every value short and code-shaped, none a name word: a status, a kind, a grade (at most 40 of them), or any
        number of them in a column named as a code or key (a worksheet's code, unique: scrambled, two could clash)."""
        many = bool(re.search(r"(^|_)(code|key|slug)$", col["c"]))
        # an array's elements, not its arrays (misconception_codes: a few codes in many combinations)
        each = f'unnest("{col["c"]}")' if col["d"] == "ARRAY" else f'"{col["c"]}"'
        values = [
            r["v"]
            for r in conn.execute(
                f"select distinct v from (select {each}::text as v from {q(col)}) x where v is not null"
                + ("" if many else " limit 41")
            )
        ]
        def label(v: str) -> bool:  # a few words of a list ("Nursery (Gurukul)", "Grade 5"), never a whole person's name
            return (
                bool(LABEL.fullmatch(v))
                and not DATE_SHAPE.search(v)
                and " ".join(re.findall(LETTERS + "+", v.lower())) not in full
            )

        return (many or len(values) <= 40) and all(
            (code_shaped(v) or label(v)) and not (has_name and has_name.search(v)) for v in values
        )

    for t in EMPTIED:
        if conn.execute("select to_regclass(%s) as r", (f"public.{t}",)).fetchone()[
            "r"
        ]:
            conn.execute(f"truncate public.{t} cascade")
    for col in cols:
        if col["g"] or (col["s"] == "public" and col["t"] in EMPTIED):
            continue
        where = f"{col['s']}.{col['t']}.{col['c']}"
        AT[0] = where
        if col["d"] == "bytea":
            # a file's size column beside it (a check holds octet_length(body) = size_bytes) takes the grey pixel's size
            sizes = [
                c["c"]
                for c in cols
                if (c["s"], c["t"]) == (col["s"], col["t"])
                and c["d"] in ("integer", "bigint")
                and re.search(r"(^|_)(size|bytes|byte_count|length)(_bytes)?$", c["c"])
            ]
            also = "".join(f', "{c}" = {len(GREY)}' for c in sizes)
            conn.execute(
                f'update {q(col)} set "{col["c"]}" = %s{also} where "{col["c"]}" is not null',
                (GREY,),
            )
            continue
        if re.search(r"hash|secret|token|password", col["c"]) and col["d"] in TEXT:
            conn.execute(
                f'update {q(col)} set "{col["c"]}" = {"null" if col["n"] else "encode(sha256(gen_random_uuid()::text::bytea), 'hex')"}'
            )
            continue
        if col["d"] == "date":
            if re.search(r"birth|born|dob", col["c"]):
                conn.execute(
                    f"""update {q(col)} set "{col["c"]}" = date_trunc('month', "{col["c"]}")::date + (random() * 27)::int"""
                )
            continue
        content = is_content(col)
        keep = content or (col["s"], col["t"], col["c"]) in coded
        changed = []
        lits = frozenset(listed.get((col["s"], col["t"], col["c"]), ()))
        if col["d"] in TEXT:
            keep = keep or a_code(col)
            for r in rows(conn, col):
                new = text(r["v"], keep, lits)
                if new != r["v"]:
                    changed.append((new, r["ctid"]))
        elif col["d"] == "ARRAY" and col["u"] in TEXTS:
            keep = keep or a_code(col)
            for r in rows(conn, col):
                new = [None if x is None else text(x, keep, lits) for x in r["v"]]
                if new != r["v"]:
                    changed.append((new, r["ctid"]))
        elif col["d"] in ("jsonb", "json"):
            for r in rows(conn, col):
                new = leaf(r["v"], keep=content)
                if new != r["v"]:
                    changed.append((json.dumps(new), r["ctid"]))
        if changed:
            cast = "::jsonb" if col["d"] in ("jsonb", "json") else ""
            conn.cursor().executemany(
                f'update {q(col)} set "{col["c"]}" = %s{cast} where ctid = %s::tid',
                changed,
            )
            print(f"  {where}: {len(changed)} masked")
    conn.commit()
    return names, emails, phones, full


def check(conn, names: set[str], emails: set[str], phones: set[str], full: set[str]) -> Counter:
    """Knows nothing of the mask: every column, as text, searched for live's people. In the school's own content (where a
    question's "Riya" may be anyone's name) it hunts whole names, first and last together, rather than single words."""
    named = name_pattern(names)
    whole = (
        re.compile("|".join(re.escape(f) for f in sorted(full, key=len, reverse=True)))
        if full
        else None
    )
    found: Counter[str] = Counter()
    cols = columns(conn)
    is_content = content_test(cols)
    for col in cols:
        if col["d"] == "bytea":
            continue
        content = is_content(col)
        for r in conn.execute(
            f'select lower("{col["c"]}"::text) as v from {q(col)} where "{col["c"]}" is not null'
        ):
            v = r["v"]
            if emails and any(e in v for e in emails):
                found[f"{col['s']}.{col['t']}.{col['c']} (an email)"] += 1
            if phones and any(
                d[-10:] in phones
                for d in re.findall(r"\d{10,}", re.sub(r"(?<=\d)[ ()-]+(?=\d)", "", v))
            ):
                found[f"{col['s']}.{col['t']}.{col['c']} (a phone)"] += 1
            if named and not content and named.search(v):
                found[f"{col['s']}.{col['t']}.{col['c']} (a name word)"] += 1
            if whole and content and whole.search(" ".join(re.findall(LETTERS + "+", v))):
                found[f"{col['s']}.{col['t']}.{col['c']} (a whole name)"] += 1
    return found


def main() -> None:
    try:
        with psycopg.connect(URL, row_factory=dict_row, autocommit=False) as conn:
            conn.execute(
                "set session_replication_role = replica"
            )  # the append-only and forbid triggers: this copy only
            conn.execute("set statement_timeout = 0")
            names, emails, phones, full = mask(conn)
            found = check(conn, names, emails, phones, full)
    except (
        Exception
    ) as e:  # never a row in the log: the kind of error and its code only
        print(
            f"::error::masking stopped at {AT[0] or 'the start'}: {type(e).__name__} {getattr(getattr(e, 'diag', None), 'sqlstate', '') or ''}"
            f" {getattr(getattr(e, 'diag', None), 'constraint_name', '') or ''}"
        )
        sys.exit(1)
    if found:
        for where, k in found.most_common():
            print(f"::error::live's people are still in {where}: {k} rows")
        sys.exit(1)
    print(
        f"checked: no name word ({len(names)}), email ({len(emails)}) or phone ({len(phones)}) of live's people is left"
    )


if __name__ == "__main__":
    main()
