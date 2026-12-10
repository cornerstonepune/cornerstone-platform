# B2 last three to 12 on live (10 Dec, night)

Live re-measure 21:00 UTC after PR 1518 left three faults:
- /library 1440 P3: worded answers ("The first wrong digit is in the hundreds column") spilled out of the 8rem Answer column. The column widens to 24rem when a page holds a worded answer, and a worded answer wraps inside it.
- /children/assessments/upload 1440 P3: the "Place page" button cell was read as wrapped text (the button's padded box and its text sit on two lines of the range). The button now sits in a div, like the kit's other action cells.
- /educator/materials/review P5: the educator area's own white backing (components/educator/area.tsx) over a white page counted as one oversized box on a short page. The backing is gone; the page looks the same.
Local probe v2.6.1: /library and upload 12/12 at 1440 and 390. Materials review needs the engine locally, so it is measured on live only.
