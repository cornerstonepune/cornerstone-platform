# The pull request walk stopped on three things no change had touched (28 Dec 2026)

- `/children/parents` at 390 px: "You reply" was drawn under the Reply button (both sit in one place on a card). A real break, on live too; the card now shows the button alone.
- `/setup/question-bank/JRSI-857c34yk` "not found": not on live. The mask scrambled a question's key inside `curriculum_proposal`, so the link from the Question bank's proposals led nowhere. The mask now keeps question keys. It takes effect when `mask live` next runs (Sundays 02:00 IST, or by hand).
- `layout-sweep.mjs` crashed saving a screenshot for a practice paper whose address holds its list of areas. It cuts long names now. The sweep only takes a screenshot of a page with a break, so that page has one of its own, which the crash hid.
