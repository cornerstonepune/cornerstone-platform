"""A question left out of an assessment's marks, and put back (ADR 0168, drawing S22 R9a/R9b): the educator's word, once,
for every child's paper of the assessment, kept as a row of the one history log (table `assessment`, op `leave_out` or
`put_back`, row the assessment's key). The newest row for a question stands; both stay. In the same transaction every
child of the assessment has `child_skill_state` rebuilt, so levels and next difficulty move at once. The views of
migration 20270306090000 (`paper_assessment`, `question_left_out`, `answer_left_out`) are the reading side.

Skeleton (seed of ticket 1183): `tests/test_leave_out.py` is the spec.
"""


def leave_out(conn, key: str, answer: str, also: list[str], why: str, words: str, by: str) -> dict:
    """Leave the question `answer` (an `item_result.id`) is an answer of out of the marks of the assessment `key`, and
    the same item's other boxes named in `also` (their `rid`s; never `ans`), for every child's paper of it.
    `why` is one of format / printing / not_taught / other; `words` (non-blank, at most 200) is the row's reason.
    A box already out writes nothing. Refuses (ValueError, in words) an unknown answer, a key that is not the
    answer's paper's, a question with no number on the page, a box of another item, and an unknown person.
    → {"key", "left_out": [labels written], "children": n}."""
    raise NotImplementedError("ticket 1183: leave a question out of an assessment's marks")


def put_back(conn, key: str, answer: str, by: str) -> dict:
    """Put the box `answer` is an answer of back into the marks of the assessment `key`, when it is out now: one row,
    op `put_back`, and the same rebuild. → {"key", "put_back": [label] or [], "children": n}."""
    raise NotImplementedError("ticket 1183: put a left-out question back into an assessment's marks")
