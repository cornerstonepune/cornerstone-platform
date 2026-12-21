# Handoff: nightly-green-1221b (21 Dec 2026)

- What: u78:280 ("a child's papers are walked from paper to paper") failed on CI, twice in one full run (21 Dec,
  run 50711843584) and flaky in the next: after "previous", the page still showed the newer paper's skill lanes for 5 s.
  The screenshot taken after shows the right (older) paper: the move was slow, not wrong.
- Cause: the paper page named every mistake of the school on each load (`misconceptionNames()`, every code x every
  operation through `mistake_name`): 300-430 ms per load locally, several seconds on CI. Locally the u78 file failed the
  same way once while the machine was busy.
- Fix: `misconceptionNames(child, codes)` takes the codes wanted; the paper page asks for its answers' mistakes and the
  ones offered for a wrong answer no named mistake explains (`unnamed` shortlists): the only names it shows.
- Measured: u78 file 90 s -> 56 s locally, 10/10 passing.
- Next if still slow: the assessment's papers list query on that page (~250-430 ms locally, answer_left_out).
