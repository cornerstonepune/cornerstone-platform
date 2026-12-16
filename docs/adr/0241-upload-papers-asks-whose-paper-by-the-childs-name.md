# ADR 0241: Upload papers asks "whose paper is this?" by the child's name

Status: accepted (Nimish, 16 Dec 2026: "all these representations are v poorly done; educators getting tremendously confused",
and "where the system has doubt it can't use Sr. No.; it should always put in the Student Name")
Amends: ADR 0184 (point 7: a child was a class and Sr. No., never a name)
Goal: none — proved by apps/web/tests/u184-upload-papers.spec.ts
Screens: S20-assessments (approved; Upload papers sits under it)

## Context
Educators opened Upload papers and could not tell what to do: stat boxes ("4 Files this week, 3 Pages need you"), "28 of 43
pages are on their child's paper", a table of "no code read" rows with a "Place page" button, and a form that asked for a code.
Pressing Enter sent an empty code, and the refusal ("Type the code printed on the page (20 letters and digits at most)")
appeared at the top of the page, naming no page. A child was named by Sr. No. only, but the paper carries the child's name.

## Decision
1. The page says what it is for in one sentence, then one plain line: "This week: N files, N pages. N found their child,
   N need you to name the child." No stat boxes. The two views are "Pages to name N" and "Pages filed N".
2. Every page whose code could not be read is its own card: the page's picture large (full width on a phone, 20rem beside the
   question on a wide screen, drawn at 100 dpi instead of 60 so a written name is readable), the question "Whose paper is
   this?", and one picker of children, labelled by first name, then class and Sr. No. Papers short of a page come first.
   Save is the one button. Typing the code and "Not an answer page" sit folded under "Child not in the list, or not an
   answer page?".
3. A refusal is said on that page's card (`place=<run>:<page>`), not at the top of the page.
4. The child's first name is read through `pii.read_child` (it logs who asked), only for children the person already sees
   (`seesSheet`, `seesCapture`). Another class's papers stay counted, never named. "Pages filed" shows first names
   (Sr. No. in the tip) and "Found by: its code N · named by you N" instead of "QR / printed code / by you".

## Not done
- The Reading view of an assessment (reading/scans-table.tsx) still names children by Sr. No.; same change there next.
