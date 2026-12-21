"""Mask a copy of live for staging and the pull request walk (ADR 0276). Runs on the runner's copy only, never on live.

Live's rows keep their shape, their counts and their lengths; nothing that says who a person is stays:
1. People (`pii`): every name becomes an invented one of about the same length, every email p<n>@example.test, every
   phone 55555xxxxx, a birthday moves within its month, any other words are scrambled letter by letter. The same value
   gets the same mask everywhere, so a family's two rows, or an email kept as "recorded by", still match.
2. Words about people (outside the school's own content, CONTENT below): a value that is free text (a note, a message, a
   reason) or holds any word of a person's name is scrambled letter for letter, keeping its length, spaces and lines.
   jsonb the same, leaf by leaf.
3. Files (every bytea: scans, photos, voice notes, documents) become one grey pixel. Sign-in links, push devices, password
   hashes and the access log are emptied.
4. The check: every name word (4+ letters) of live's people is looked for in every text left in the copy. One found and
   this exits 1, naming only the table and column, so nothing is dumped.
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
    sys.exit("mask_live.py masks the runner's own copy only: DATABASE_URL must be 127.0.0.1 or localhost")

R = random.Random()  # a fresh mask each run: nothing to reverse
GREY = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108000000003a7e9b55"
    "0000000a4944415478da63680000008200814f3f4b4c0000000049454e44ae426082"
)
# The school's own content: curriculum, bank, lessons, settings, fees' rules. No row is about a person, so its words are
# kept (a question's "Riya has 5 apples" is not a child's record); exact emails in it (made_by) are still masked.
CONTENT = re.compile(
    r"^(academic_year|access_(group|kind|reach|role_group|table)|activity(_material|_objective|_part_source|_skill)?|"
    r"approval_(kind|state)|assessment_name|blueprint|campus|case_dimension|club(_session)?|config|curriculum_\w+|"
    r"difficulty|domain|evidence_(kind|scale)|fee_(band|band_grade|head|plan|example)|framework(_statement)?|grade|"
    r"item(_objective_tag|_registry_skill|_key_change)?|learning_objective(_skill)?|lesson|level_rule|link_(status|strength)|"
    r"material_(alias|item|unit_conversion)|milestone|misconception|objective_(link|statement)|observation_(entry_mode|"
    r"outcome|route)|passage|period|playbook(_step)?|programme_word|prompt(_sheet)?|question_(format|objective|type)|"
    r"report_item|role|rubric|rung|school_class|school_day|sheet_template|skill(_\w+)?|state_colour|subject|"
    r"english_sample(_edit|_wrong)?|maths_sample|eval_case|gold(_finding)?|"
    r"taxonomy_case|tenant|threshold|ticket_(level|type)|timetable_(block|limit|slot)|topic|trait|transport_route|"
    r"validation_(rule|stage)|year_programme)$"
)
EMPTIED = ("access_log", "password_link", "password_ask", "sign_in_failure", "staff_push", "parent_link")
FREE = re.compile(
    r"(note|text|body|words|message|comment|reason|detail|summary|description|content|answer|title|remark|feedback|"
    r"transcript|caption|question|reply|why|said|story|address|draft)"
)
# words a staff "name" holds that are not a person's (the layout robot, "Office", role words): masked as names all the same,
# but not hunted through every code and status of the copy
NOT_NAMES = set(
    "robot layout check test demo admin office school cornerstone gurukul neev educator coordinator owner family mother "
    "father guardian parent teacher sir madam mrs miss the and for founder head principal accounts staff".split()
)


AVOID: list[re.Pattern] = []  # the real name words, once known: a scramble never spells one by chance


def scramble(s: str) -> str:
    out = _scramble(s)
    for _ in range(50):
        hit = AVOID and AVOID[0].search(out)
        if not hit:
            break
        out = out[: hit.start()] + _scramble(out[hit.start() : hit.end()]) + out[hit.end() :]
    return out


def _scramble(s: str) -> str:
    """Letters become random letters of the same case, digits random digits: length, spaces, lines and punctuation stay."""
    out = []
    for ch in s:
        if "a" <= ch <= "z":
            out.append(chr(R.randint(97, 122)))
        elif "A" <= ch <= "Z":
            out.append(chr(R.randint(65, 90)))
        elif ch.isdigit():
            out.append(str(R.randint(0, 9)))
        elif ch.isalpha():  # Devanagari and the like
            out.append("x")
        else:
            out.append(ch)
    return "".join(out)


SOUNDS = "ka ra vi sha na ma ta ya la ni dha ksha pra sa ru vee an ish ga jo de ha pa mi bha vya tri"


def fake_name(like: str, real: set[str]) -> str:
    """An invented name, word for word as long as `like` (keeping its spaces, hyphens and brackets), made of syllables and
    never a word of a real person's name, so the check below can tell a mask from a leak."""
    sounds = SOUNDS.split()

    def word(m: re.Match) -> str:
        n = len(m.group())
        for _ in range(200):
            w = ""
            while len(w) < n:
                w += R.choice(sounds)
            w = w[:n].capitalize() if m.group()[:1].isupper() else w[:n]
            if w.lower() not in real:
                return w
        return "X" * n

    return re.sub(r"[A-Za-z]+", word, like)


def columns(conn, schema: str | None = None) -> list[dict]:
    return conn.execute(
        "select c.table_schema as s, c.table_name as t, c.column_name as c, c.data_type as d, c.is_nullable = 'YES' as n"
        " from information_schema.columns c join information_schema.tables t using (table_schema, table_name)"
        " where t.table_type = 'BASE TABLE' and c.table_schema in ('public', 'pii', 'internal')"
        " and (%s::text is null or c.table_schema = %s)"
        " and c.data_type in ('text', 'character varying', 'jsonb', 'json', 'bytea', 'date')"
        " order by 1, 2, 3",
        (schema, schema),
    ).fetchall()


def q(c: dict) -> str:
    return f'"{c["s"]}"."{c["t"]}"'


def rows(conn, col: dict):
    return conn.execute(
        f'select ctid, "{col["c"]}" as v from {q(col)} where "{col["c"]}" is not null'
    ).fetchall()


def update(conn, col: dict, changed: list[tuple]) -> None:
    if changed:
        cast = "::jsonb" if col["d"] in ("jsonb", "json") else ""
        conn.cursor().executemany(
            f'update {q(col)} set "{col["c"]}" = %s{cast} where ctid = %s::tid', changed
        )


def main() -> None:
    with psycopg.connect(URL, row_factory=dict_row, autocommit=False) as conn:
        conn.execute(
            "set session_replication_role = replica"
        )  # the append-only and forbid triggers: this copy only
        conn.execute("set statement_timeout = 0")
        pii = [c for c in columns(conn, "pii")]
        # a column a check or a key holds to set values is a code, never words about a person: it is not
        # scrambled (a scrambled code breaks its check). It is still re-keyed where it holds a masked value, and still
        # searched by the check at the end, which skips nothing but files, dates and the school's content.
        coded = {
            (r["s"], r["t"], r["c"])
            for r in conn.execute(
                "select n.nspname as s, t.relname as t, a.attname as c from pg_constraint k"
                " join pg_class t on t.oid = k.conrelid join pg_namespace n on n.oid = t.relnamespace"
                " join pg_attribute a on a.attrelid = t.oid and a.attnum = any (k.conkey)"
                " where k.contype in ('c', 'f') and cardinality(k.conkey) >= 1"
            )
        }

        # 1. people: a mask for every value, by kind
        masks: dict[str, str] = {}
        names: set[str] = set()
        for col in pii:
            if col["d"] in ("text", "character varying") and "name" in col["c"] and "email" not in col["c"]:
                for r in rows(conn, col):
                    names.update(
                        w.lower() for w in re.findall(r"[A-Za-z]{3,}", r["v"]) if w.lower() not in NOT_NAMES
                    )
        n = 0
        for col in pii:
            if col["d"] not in ("text", "character varying"):
                continue
            kind = (
                "email"
                if "email" in col["c"]
                else "phone"
                if re.search(r"phone|mobile|whatsapp|wa_", col["c"])
                else "name"
                if "name" in col["c"]
                else None
            )
            if not kind:
                continue
            for r in rows(conn, col):
                v = r["v"]
                if not v.strip() or v in masks:
                    continue
                n += 1
                if kind == "email":
                    masks[v] = f"p{n}@example.test"
                elif kind == "phone":
                    masks[v] = f"55555{n % 100000:05d}"
                else:
                    masks[v] = fake_name(v, names)
                    names.update(
                        w.lower() for w in re.findall(r"[A-Za-z]{3,}", v) if w.lower() not in NOT_NAMES
                    )
        # an email's or a phone's other spellings (case) mask the same
        masks.update({k.lower(): m for k, m in list(masks.items()) if "@" in k})
        if names:
            AVOID.append(
                re.compile(
                    r"\b(" + "|".join(sorted(map(re.escape, names), key=len, reverse=True)) + r")\b", re.I
                )
            )
        print(f"people: {n} values masked; {len(names)} name words to keep out")
        name_re = (
            re.compile(r"\b(" + "|".join(sorted(map(re.escape, names), key=len, reverse=True)) + r")\b", re.I)
            if names
            else None
        )

        def mask_text(v: str, free: bool) -> str:
            if v in masks:
                return masks[v]
            if v.lower() in masks:
                return masks[v.lower()]
            if free or (name_re and name_re.search(v)) or "@" in v:
                return scramble(v)
            return v

        def mask_json(x, free: bool):
            if isinstance(x, str):
                return mask_text(x, free or " " in x.strip())
            if isinstance(x, list):
                return [mask_json(y, free) for y in x]
            if isinstance(x, dict):
                return {k: mask_json(y, free) for k, y in x.items()}
            return x

        for t in EMPTIED:
            if conn.execute("select to_regclass(%s)", (f"public.{t}",)).fetchone()["to_regclass"]:
                conn.execute(f"truncate public.{t} cascade")
        for col in columns(conn):
            content = col["s"] == "public" and CONTENT.match(col["t"])
            if col["t"] in EMPTIED and col["s"] == "public":
                continue
            if col["d"] == "bytea":
                conn.execute(f'update {q(col)} set "{col["c"]}" = %s where "{col["c"]}" is not null', (GREY,))
                continue
            if re.search(r"hash|secret|token", col["c"]):
                conn.execute(
                    f'update {q(col)} set "{col["c"]}" = {"null" if col["n"] else "md5(random()::text)"}'
                )
                continue
            if col["d"] == "date":
                if col["s"] == "pii" and re.search(r"birth|born", col["c"]):
                    conn.execute(
                        f"""update {q(col)} set "{col["c"]}" = date_trunc('month', "{col["c"]}")::date + (random() * 27)::int"""
                    )
                continue
            # a code (a check or a key holds it to set values) is only re-keyed where it is a masked value
            code = (col["s"], col["t"], col["c"]) in coded
            free = bool(FREE.search(col["c"]))
            changed = []
            for r in rows(conn, col):
                if col["d"] in ("jsonb", "json"):
                    if content:
                        continue
                    new = mask_json(r["v"], free)
                    if new != r["v"]:
                        changed.append((json.dumps(new), r["ctid"]))
                else:
                    v = r["v"]
                    new = masks.get(v, masks.get(v.lower(), v)) if content or code else mask_text(v, free)
                    if new != v:
                        changed.append((new, r["ctid"]))
            update(conn, col, changed)
            if changed:
                print(f"  {col['s']}.{col['t']}.{col['c']}: {len(changed)} masked")
        conn.commit()

        # 4. the check: no name word of live's people left anywhere outside the school's content (4+ letters)
        long_names = {w for w in names if len(w) >= 4}
        check = (
            re.compile(
                r"\b(" + "|".join(sorted(map(re.escape, long_names), key=len, reverse=True)) + r")\b", re.I
            )
            if long_names
            else None
        )
        found: Counter[str] = Counter()
        # and no real email or phone, anywhere, content included (exactly as live held it, in any case)
        exact = {k.lower() for k in masks if "@" in k or re.fullmatch(r"[+\d][\d ()-]{6,}", k)}
        if exact:
            for col in columns(conn):
                if col["d"] in ("bytea", "date"):
                    continue
                for r in conn.execute(
                    f'select lower("{col["c"]}"::text) as v from {q(col)} where "{col["c"]}" is not null'
                ):
                    if any(e in r["v"] for e in exact):
                        found[f"{col['s']}.{col['t']}.{col['c']} (an email or phone)"] += 1
        if check:
            for col in columns(conn):
                if col["d"] in ("bytea", "date") or (col["s"] == "public" and CONTENT.match(col["t"])):
                    continue
                for r in conn.execute(
                    f'select "{col["c"]}"::text as v from {q(col)} where "{col["c"]}" is not null'
                ):
                    if check.search(r["v"]):
                        found[f"{col['s']}.{col['t']}.{col['c']}"] += 1
        if found:
            for where, k in found.most_common():
                print(f"::error::a live name word is still in {where} ({k} rows)")
            sys.exit(1)
        print(f"checked: none of {len(long_names)} name words is left outside the school's content")


if __name__ == "__main__":
    main()
