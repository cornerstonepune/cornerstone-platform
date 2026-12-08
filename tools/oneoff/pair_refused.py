"""Pair the Fee Tracker rows the 2026-27 load refused with live children that have no 2026-27 fee line.

Runs on Nimish's Mac only (names stay there). Reads LIVE: read-only, unless --write, which edits only the
local CSV's Student column for the rows you confirm. Never writes to the database.

  python -I pair_refused.py ~/Downloads/dues-2026-27-fixed.csv            # show pairs
  python -I pair_refused.py ~/Downloads/dues-2026-27-fixed.csv --write    # write the record's spelling
"""
import csv, difflib, os, sys
import psycopg

REFUSED = ["38", "87", "116", "127", "134"]
GRADE = {"pg": "PG", "playgroup": "PG", "nursery": "N", "jkg": "K1", "k1": "K1", "skg": "K2", "k2": "K2",
         "grade 1": "G1", "grade 2": "G2", "grade 3": "G3", "grade 4": "G4"}

path, write = os.path.expanduser(sys.argv[1]), "--write" in sys.argv
rows = list(csv.DictReader(open(path, encoding="utf-8-sig")))
conn = psycopg.connect(os.environ["DATABASE_URL"])
live = conn.execute("""
  with p as (select distinct plan_id from fee_charge where note like '2026-27 fee tracker%')
  select y.grade_code, cp.name, btrim(pc.first_name || ' ' || pc.last_name)
  from child c join pii.child pc on pc.child_id = c.id
  join year_programme y on y.child_id = c.id
   and y.academic_year_id = (select id from academic_year where current_date between starts_on and ends_on)
  join campus cp on cp.id = y.campus_id
  where c.active and not exists (select 1 from fee_charge f where f.child_id = c.id and f.plan_id in (select plan_id from p))
""").fetchall()
print(f"live children with no 2026-27 fee line: {len(live)}  (expected 5)\n")
pairs, used = {}, set()
for r in rows:
    if r["Sheet row"] not in REFUSED:
        continue
    g = GRADE.get(r["Grade"].strip().lower(), "?")
    cands = sorted(((difflib.SequenceMatcher(None, r["Student"].lower(), n.lower()).ratio(), n, cp)
                    for gc, cp, n in live if gc == g), reverse=True)
    print(f"row {r['Sheet row']:>3}  sheet: {r['Student']!r}  grade {r['Grade']} -> {g}")
    for s, n, cp in cands:
        print(f"         record: {n!r}  ({cp})  similarity {s:.2f}")
    if len(cands) == 1 or (cands and cands[0][0] - cands[1][0] > 0.2):
        pairs[r["Sheet row"]] = cands[0][1]
print()
for k, v in pairs.items():
    used.add(v)
print(f"PAIRED {len(pairs)} of 5 by grade (rows {', '.join(sorted(pairs, key=int))}); "
      f"unpaired rows: {', '.join(x for x in REFUSED if x not in pairs) or 'none'}")
if write:
    if input("Write the record's spelling into Student for the paired rows? Type yes: ").strip() != "yes":
        sys.exit("nothing written")
    for r in rows:
        if r["Sheet row"] in pairs:
            r["Student"] = pairs[r["Sheet row"]]
    w = csv.DictWriter(open(path, "w", newline="", encoding="utf-8"), fieldnames=list(rows[0]))
    w.writeheader(); w.writerows(rows)
    print(f"wrote {len(pairs)} rows to {path}")
