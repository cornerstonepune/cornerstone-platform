# A parent entered twice becomes one (ADR 0331, 30 Dec 2026)

- `pii.merge_parent` / `pii.unmerge_parent` (migration 20270628100000), test `test_parent_merge.py`. No screen or route calls them, and nobody is merged by the migration.
- Next: the office says yes or no for each pair in families 6, 15, 37, 44 and 61. Then one migration merges the pairs said yes to, found by family number and first name,
  the entry with the phone kept.
- The import skips a merged entry's old spelling.
