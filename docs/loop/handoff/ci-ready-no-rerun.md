# Marking a draft ready no longer re-runs its checks

- `ci.yml` starts on opened, synchronize and reopened only. A pull request's checks are those of its last push.
- Found on merging #1874: un-drafting started a second full run. Why it matters twice over: ADR 0325, last note.
- Unverified until the next merge that adds nothing to its branch: main's `plan` job should print `proven=true`.
- `docs/screens/` (pictures the browser tests take) counts as website and `GLOSSARY.md` as a document: on #1875 and #1879 either one alone would have brought in the engine's tests.
