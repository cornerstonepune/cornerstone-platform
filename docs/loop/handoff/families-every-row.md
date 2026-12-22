# Families: every row fits its cells (21 Dec 2026)

## Why
After #1765 the layout check (docs/ux/layout-check.js) run on live Families with every row (?all=1) at 1440 still found 6 breaks:
a long child name, long "class · office" next-year lines, "Daycare only" 2px past Class now. The nightly live sweep only sees the
first 10 rows, and staging's demo names are short, so neither caught them.

## Done
- families.css: every text line in a non-number cell wraps inside its cell; figures (td.num, .num) and the grade chip never break.
- Class now 8.5rem; family page Phone 7.5rem, WhatsApp OK 8.5rem (Parents table fit the window with long names).
- deploy/staging/seed_demo.py: one demo family with live-length names (two-word first names, double surname, "(parent)" in a
  surname), appended after the random families so the rest of the seed is unchanged. The staging layout sweep now meets long names.

## Checked
Local, a family renamed to live-length names: layout check 0 breaks on the list, the window and the family page, at 1440 and 390.
