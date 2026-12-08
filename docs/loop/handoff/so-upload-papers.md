# Handoff — SO-upload-papers (plan)

State (8 Dec 2026): plan for ADR 0184. Drawing `design/wireframes/SO-upload-papers.html` (SO-* waiver, no approval needed).
Seed tests: `packages/engine/tests/test_upload_any_papers.py` (8 red until the engine ticket), `apps/web/tests/u184-upload-papers.spec.ts`
(red until the web ticket). core.txt +3 engine tests; test_core_budget +3 engine, +1 browser (u184 test 1 is @core).
Page charter B6 amended (Upload papers is a page again). GLOSSARY: Upload papers, Needs you, set aside.

Next: two tickets, engine first (inbox.give code/skip, given_codes, set_aside, copies.read codes/set_aside, printed/typed/template_id
on copy lines, sha256 once-only in inbox.start, route + engine-routes.ts), then web (the page, rail line, actions, query).

Traps:
- tests/test_inbox.py asserts the exact statement log of `inbox.start` on success (lock, insert, commit): the same-file check must
  live inside the insert's WHERE, with a second query only on refusal.
- tests/test_upload.py stubs `inbox.start(tenant, path, actor, pages=None)`: the upload route must not pass new arguments to it.
- A page set aside is not read again, so `give(skip=True)` must not need the file.
