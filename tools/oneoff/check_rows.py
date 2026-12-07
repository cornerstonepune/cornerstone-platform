"""One-off: for the given sheet rows, is each row's loaded 2026-27 money on the child that row now matches?
Prints sheet rows, amounts and OK/WRONG only, never a name.  python check_rows.py <fixed.csv> 43 103 138 144"""
import csv, os, re, sys
import psycopg

ACTOR = "Nimish: 2026-27 load check"
norm = lambda s: re.sub(r"\s+", " ", re.sub(r"\(.*?\)", " ", s or "")).strip().lower()
rows = {r["Sheet row"]: r for r in csv.DictReader(open(os.path.expanduser(sys.argv[1]), encoding="utf-8-sig"))}
with psycopg.connect(os.environ["DATABASE_URL"]) as db:
    t = db.execute("select id from tenant where slug = %s", (os.getenv("TENANT_SLUG", "cornerstone-pune"),)).fetchone()[0]
    for n in sys.argv[2:]:
        want = norm(rows[n]["Student"])
        match = [c for (c,) in db.execute("select pii.find_children(%s, %s, %s)", (t, want, ACTOR))
                 if norm(" ".join(db.execute("select first_name, last_name from pii.read_child(%s, %s)", (c, ACTOR)).fetchone())) == want]
        loaded = db.execute("""select child_id, sum(amount) from fee_charge where tenant_id = %s and kind <> 'reversal'
                               and note = %s and id not in (select reverses from fee_charge where reverses is not null)
                               group by child_id""", (t, f"2026-27 fee tracker, sheet row {n}")).fetchall()
        if not loaded:
            print(f"row {n}: not loaded")
        for child, amt in loaded:
            ok = len(match) == 1 and match[0] == child
            print(f"row {n}: Rs {amt:,.0f} loaded on {'the RIGHT child' if ok else 'the WRONG child'}")
    db.commit()  # keeps the access_log rows of these reads
