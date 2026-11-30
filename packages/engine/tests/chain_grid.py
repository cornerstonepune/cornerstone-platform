"""The first rows of the school's Grade 1 syllabus tab ('Curriculum - G1'), as the Sheets API returns them (read 30 Nov
2026), shared by the chain's tests. The words are the school's; nothing here is sorted or rewritten."""

import json

from engine.core import settings

LAYOUT = json.loads((settings.SEED / "sources" / "layouts.json").read_text())["CS-SYLLABUS"]

GRID = [
    ["", "Cornerstone School Syllabus - Grade 1"],
    ["", "Numeracy"],
    ["", "Term 1 "],
    ["", "Sr. No", "Units", "Subunits"],
    ["", "1", "Numbers & Place Value",
     "• Counting to 100 (forwards and backwards)\n• Reading and writing 2-digit numbers\n• Understanding tens and ones"],
    ["", "3", "Money", "• Recognising coins and notes\n• Writing amounts in figures (₹ / £ as per usage)"],
]  # fmt: skip
