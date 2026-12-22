"""No paper holds the same question twice, and a paper mixes its kinds of question (Achal, 21 Dec 2026).

The bank holds many questions that differ only in how they are drawn: the same octagonal prism turned a few degrees,
the same nets in another order under other letters. Drawn at random, a Grade 3 paper printed "Name this prism by the
shape of its ends" twice, both octagonal prisms. So a paper takes its questions in this order:

1. never a twin of one it already holds (`twin`: the same words and the same thing drawn, however turned, sized,
   lettered or ordered), unless the level holds nothing else, so the paper is still made;
2. then the paper's own order (`before`: fresh before seen, the area's skill, the child's mistake);
3. then the kind of question (`item.template`) the paper has used least, so one area of four questions at a level
   with three kinds prints all three before any twice;
4. then as the draw shuffled them.

Pure: it reads no database.
"""

import json
from collections import Counter
from collections.abc import Callable, Iterable
from typing import Any

# How a figure is shown, not what it is: its turn, its size on the page, its letter.
LOOK = frozenset({"yaw", "turn", "size", "tag"})


def _what(v: Any) -> Any:
    if isinstance(v, dict):
        return {k: _what(x) for k, x in sorted(v.items()) if k not in LOOK}
    if isinstance(v, list):
        out = [_what(x) for x in v]
        return (
            sorted(out, key=lambda x: json.dumps(x, sort_keys=True))
            if out and all(isinstance(x, dict) for x in out)
            else out
        )
    return v


def twin(item: dict) -> str:
    """What a question asks, as a child would see it: its words and what it draws, without how it is drawn. Two
    questions with the same `twin` are the same question to a child."""
    spec = item.get("spec")
    if isinstance(spec, str):
        spec = json.loads(spec)
    return json.dumps(
        [item.get("template"), (item.get("stem") or "").strip(), _what(spec or {})], sort_keys=True
    )


def spread(
    rows: list[dict], want: int, before: Callable[[dict], tuple] = lambda r: (), held: Iterable[str] = ()
) -> list[dict]:
    """`want` of `rows` (already in the draw's order) as a paper takes them: no twin of one taken or `held` (the
    twins of the paper's earlier areas) while any other is left, then `before`, then the kind used least, then
    the draw's order."""
    twins, kinds, out = set(held), Counter(), []
    left = [(i, r, twin(r), before(r)) for i, r in enumerate(rows)]
    while left and len(out) < want:
        at = min(
            range(len(left)),
            key=lambda j: (left[j][2] in twins, left[j][3], kinds[left[j][1].get("template")], left[j][0]),
        )
        _, r, t, _ = left.pop(at)
        out.append(r)
        twins.add(t)
        kinds[r.get("template")] += 1
    return out
