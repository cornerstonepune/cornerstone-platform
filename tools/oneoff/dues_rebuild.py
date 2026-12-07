"""One-off (7 Dec 2026, Nimish's ruling): what a child owes for 2026-27 = the RED cells of the Fee Tracker's
"AY 26-27" tab (OTF, Token, 1st, 2nd instalment), not the Pending column. Rewrites the dues CSV's four owed columns
from the red cells, sets Pending to their sum and clears "Check with Karthik", so the load raises no checks.
Runs on the Mac; reads the workbook from ~/Downloads (newest .xlsx with an "AY 26-27" tab). Prints counts only.

  python dues_rebuild.py ~/Downloads/dues-2026-27-draft.csv   ->  dues-2026-27-red.csv next to it"""
import csv, sys
from pathlib import Path

import openpyxl

TAB, COLS = "AY 26-27", (15, 16, 17, 18)  # O..R: applicable OTF, Token, 1st, 2nd (1-based)
OWED = ["OTF owed", "Token owed", "1st inst owed", "2nd inst owed"]
src = Path(sys.argv[1]).expanduser()
books = sorted(Path("~/Downloads").expanduser().glob("*.xlsx"), key=lambda p: p.stat().st_mtime, reverse=True)
wb = next((b for b in (openpyxl.load_workbook(p, data_only=True) for p in books) if TAB in b.sheetnames), None)
if wb is None:
    sys.exit(f"no .xlsx with a '{TAB}' tab in ~/Downloads")
ws = wb[TAB]


def red(c):
    col = c.font.color
    return bool(col is not None and col.type == "rgb" and isinstance(col.rgb, str) and col.rgb[-6:].upper() == "FF0000")


def num(v):
    return float(str(v).replace(",", "")) if v not in (None, "") else 0.0


rows = list(csv.DictReader(src.open(encoding="utf-8-sig")))
owing = other = 0
total = other_amt = 0.0
for r in rows:
    cells = [ws.cell(int(r["Sheet row"]), c) for c in COLS]
    lines = [int(num(c.value)) if red(c) else 0 for c in cells]
    for k, v in zip(OWED, lines):
        r[k] = v
    r["School fee owed (Pending)"] = sum(lines)
    r["Check with Karthik"] = ""
    r["Note"] = ""
    owing += sum(lines) > 0
    total += sum(lines)
    if sum(lines[:3]):
        other += 1
        other_amt += sum(lines[:3])
out = src.with_name("dues-2026-27-red.csv")
with out.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)
print(f"rows {len(rows)}; owing school fee {owing}; red total Rs {total:,.0f}; "
      f"with red OTF/token/1st {other} (Rs {other_amt:,.0f}); wrote {out.name}")
