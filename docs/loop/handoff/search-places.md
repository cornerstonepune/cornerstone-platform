# Handoff: the bar's search opens places (B1b)

- Built: lib/places.ts (words per page, matched in the browser against the person's own menu pages from the walk); the search box
  offers up to two "Go to <page>" first, then children/papers/assessments as before; on focus with nothing typed, three jobs.
- Checked locally: u266 (3), u18, u13-frame, s41 pass; typecheck + eslint clean.
- Not done: voice (privacy: browser speech may send audio outside), asking in sentences (needs AI credit on live).
- Then (second PR): lib/search.ts answers "who is absent today" (absent/leave today, classes the person sees, care programmes left
  out) and finds a family by a parent's name for those holding Families. u266 tests 4-5; u18, s41, u198 pass.
