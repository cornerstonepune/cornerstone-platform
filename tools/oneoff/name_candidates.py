"""One-off, run on Nimish's Mac against live: for each dues-list row whose name does not exactly match one child in the
family record, suggest the family record's spelling. Reads names only through pii.find_children / pii.read_child (each
read logged). Writes two files next to the input (names stay on this Mac) and prints counts only.

  python3 name_candidates.py ~/Downloads/dues-2026-27-draft.csv

Out: name-fixes.csv (sheet row, sheet name, suggestion, other candidates) for you/Karthik to tick, and
dues-2026-27-fixed.csv (the dues list with each single, sure suggestion written into Student)."""
import csv, os, re, sys
from difflib import SequenceMatcher
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

ACTOR = "Nimish: 2026-27 name check"
src = Path(sys.argv[1]).expanduser()
rows = list(csv.DictReader(src.open(encoding="utf-8-sig")))
norm = lambda s: re.sub(r"\s+", " ", re.sub(r"\(.*?\)", " ", s or "")).strip().lower()

with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as db:
    t = db.execute("select id from tenant where slug = %s", (os.getenv("TENANT_SLUG", "cornerstone-pune"),)).fetchone()["id"]
    names: dict = {}

    def full(cid):
        if cid not in names:
            r = db.execute("select * from pii.read_child(%s, %s)", (cid, ACTOR)).fetchone()
            names[cid] = f"{r['first_name']} {r['last_name']}".strip() if r else ""
        return names[cid]

    def find(q):
        return [r["find_children"] for r in db.execute("select pii.find_children(%s, %s, %s)", (t, q, ACTOR))]

    fixes, sure, unsure, none, clash = [], 0, 0, 0, 0
    todo, claimed = [], set()
    for r in rows:  # pass 1: exact names load as they are and claim their child
        want = norm(r["Student"])
        if not want:
            continue
        exact = [c for c in find(want) if norm(full(c)) == want]
        if len(exact) == 1:
            claimed.add(exact[0])
        else:
            todo.append((r, want))

    def pick(want, cands):
        sheet = want.split()
        first, rest = sheet[0], sheet[1:]
        words = {w for w in sheet if len(w) > 1}
        rec = {c: norm(full(c)).split() for c in cands}
        rules = [
            # record's first AND last name both on the sheet, any order (middle names, surname first)
            lambda n: set(n) <= words,
            # same first name; every other sheet word is in the record, an initial must start the surname
            lambda n: n[0] == first and rest and all(w in n if len(w) > 1 else n[-1].startswith(w) for w in rest),
            # the sheet gives a first name only
            lambda n: not rest and n[0] == first,
        ]
        for rank, rule in enumerate(rules):
            best = [c for c, n in rec.items() if n and rule(n)]
            if len(best) == 1:
                return best[0], rank
        # spelling variants: the clearly closest full name, and the surname close too
        score = sorted(((SequenceMatcher(None, want, " ".join(n)).ratio(), c) for c, n in rec.items() if n), reverse=True)
        if score and score[0][0] >= 0.8 and (len(score) == 1 or score[0][0] - score[1][0] >= 0.1):
            c = score[0][1]
            if not rest or SequenceMatcher(None, sheet[-1], rec[c][-1]).ratio() >= 0.7:
                return c, len(rules)
        return None, None

    picks = {}
    for r, want in todo:  # pass 2: never a child another row already holds
        cands = {c for tok in want.split() if len(tok) >= 3 for c in find(tok)} - claimed
        picks[r["Sheet row"]] = (r, want, cands, pick(want, cands))
    taken = [p[3] for p in picks.values() if p[3][0]]
    for r, want, cands, (c, rank) in picks.values():
        rivals = [k for x, k in taken if x == c]
        if c and (rivals.count(rank) > 1 or min(rivals) < rank):  # another row fits this child as well or better
            clash += 1
            c = None
        if c:
            sure += 1
            r["Student"] = full(c)
            fixes.append((r["Sheet row"], want, full(c), "; ".join(sorted(full(x) for x in cands if x != c)[:5]), "suggested"))
        else:
            unsure += bool(cands)
            none += not cands
            fixes.append((r["Sheet row"], want, "", "; ".join(sorted(full(x) for x in cands)[:8]), "pick by hand"))
    db.commit()  # writes nothing but the access_log rows for these reads (keep the audit trail)

out = src.with_name("name-fixes.csv")
with out.open("w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["Sheet row", "Name on sheet", "Family record spelling (suggested)", "Other children found", "Status"])
    w.writerows(fixes)
fixed = src.with_name("dues-2026-27-fixed.csv")
with fixed.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)
print(f"names not exact: {len(fixes)}; one sure suggestion: {sure}; to pick by hand: {unsure} ({clash} where two rows wanted one child); nobody found: {none}")
dup = len([v for v in [r["Student"].strip().lower() for r in rows if r["Student"].strip()]]) - len({r["Student"].strip().lower() for r in rows if r["Student"].strip()})
print(f"rows sharing one name after fixes: {dup} (must be 0)")
print(f"wrote {out.name} and {fixed.name} next to the input")
