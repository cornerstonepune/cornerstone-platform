# Sources: the one format (ADR 0129)

One JSON file per source load. `engine curriculum sources load <file>` puts it into `framework_statement`
(`engine/w1_bank/chain_sources.py`). A private list (NCERT's Foundational outcomes) is a file outside the repository,
loaded by path; it never enters git.

```json
{"framework": {"code": "CS-SYLLABUS", "name": "...", "publisher": "...", "kind": "school", "edition": "..."},
 "level": "G1",
 "rows": [
   {"subject": "NUM", "kind": "strand", "text": "Term 1", "note": "Curriculum - G1", "ord": 1},
   {"subject": "NUM", "kind": "substrand", "parent": 0, "printed_code": "1", "text": "Numbers & Place Value", "ord": 1},
   {"subject": "NUM", "kind": "learning_objective", "parent": 1, "text": "Counting to 100 (forwards and backwards)", "ord": 1}
 ]}
```
- `parent` is the index of an earlier row of the file, or a `parent_code` already in the database (a string).
- `code` is optional: a published list keeps its printed code; otherwise the loader makes it from the words and the
  parents' words (ADR 0129, decision 2). `text` is never changed: outer spaces and the bullet mark are the only things
  `from_grid` removes.
- Kinds are `framework_statement`'s own. `level` becomes `level_code`, `subject` becomes `area`.

## Layouts (`layouts.json`)
How a tab's cells become rows: one entry per tab, seeded. `from_grid` reads only the tab it is given.
