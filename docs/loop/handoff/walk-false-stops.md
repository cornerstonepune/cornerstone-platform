# The pull request walk stopped on three things no change had touched (28 Dec 2026)

- `/children/parents` at 390 px: "You reply" was drawn under the Reply button (both sit in one place on a card). A real break, on live too; the card now shows the button alone.
- `/setup/question-bank/JRSI-857c34yk` "not found": not on live. The mask scrambled a question's key inside `curriculum_proposal`, so the link from the Question bank's proposals led nowhere. The mask now keeps question keys. It takes effect when `mask live` next runs (Sundays 02:00 IST, or by hand).
- `layout-sweep.mjs` crashed saving a screenshot for a practice paper whose address holds its list of areas. It cuts long names now. That page had a real break the crash hid, on live too: on a paper with a sentence, tick or drawing to mark, "could not read" ran over the Fix box and the "Wrong, with working" button ran out of the table. Both now wrap (`check-table.tsx`).
- Seen, not changed: the same table's headings "Child wrote" and "Fix reading only if it is wrong" are cut at 1440 px. The layout check skips headings that stick to the top.
