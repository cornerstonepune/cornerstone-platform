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

    fixes, sure, unsure, none = [], 0, 0, 0
    for r in rows:
        want = norm(r["Student"])
        if not want:
            continue
        if sum(norm(full(c)) == want for c in find(want)) == 1:
            continue  # loads as it is
        toks = [x for x in want.split() if len(x) >= 3]
        cands = {c for tok in toks for c in find(tok)}
        first = want.split()[0]
        # sure: one child whose first name is the sheet's first word and whose name holds every other sheet word that
        # is longer than one letter (or the sheet gives only a first name and one child has it)
        def fits(c):
            n = norm(full(c)).split()
            return n and n[0] == first and all(w in n for w in want.split()[1:] if len(w) > 1)
        words = {w for w in want.split() if len(w) > 1}
        # 1. record's first AND last name both on the sheet, any order (middle names, surname first)
        best = [c for c in cands if set(norm(full(c)).split()) and set(norm(full(c)).split()) <= words]
        if len(best) != 1:
            best = [c for c in cands if fits(c)]
        if len(best) != 1:
            best = [c for c in cands if norm(full(c)).split()[:1] == [first]]
        if len(best) != 1 and cands:
            # 2. spelling variants: the clearly closest full name
            score = sorted(((SequenceMatcher(None, want, norm(full(c))).ratio(), c) for c in cands), reverse=True)
            if score[0][0] >= 0.8 and (len(score) == 1 or score[0][0] - score[1][0] >= 0.1):
                best = [score[0][1]]
        others = sorted(full(c) for c in cands if c not in best[:1])
        if len(best) == 1:
            sure += 1
            r["Student"] = full(best[0])
            fixes.append((r["Sheet row"], want, full(best[0]), "; ".join(others[:5]), "suggested"))
        else:
            unsure += bool(cands)
            none += not cands
            fixes.append((r["Sheet row"], want, "", "; ".join(sorted(full(c) for c in cands)[:8]), "pick by hand"))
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
print(f"names not exact: {len(fixes)}; one sure suggestion: {sure}; to pick by hand: {unsure}; nobody found: {none}")
print(f"wrote {out.name} and {fixed.name} next to the input")
