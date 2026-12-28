# Handoff: a paper nobody has approved says so in the list (28 Dec 2026)

The 58 January evaluations (`print_status` 'new', `approved_by` null) read "Approved · 12 copies" on `/children/assessments`. The engine was never
fooled: `maker.pdf` and `given.print_opened` refuse a 'new' paper, and the assessment's own page asks for the approval. Only the list's word was wrong:
`actionOf` calls the next step of a made class paper "print", from when a class paper had no approval of its own.

- The list now says "Made · 12 copies to approve", the words for that step are "Waits for approval", and ticking such a paper sends nothing to print.
- Still open: the button in that row reads "Print" (it opens the paper's page, where Approve is). u33 and u62 hold that word, and an existing test changes only
  on a `plan/` branch: asked of Nimish on 28 Dec.
- No paper's data changed. Test: u307.
