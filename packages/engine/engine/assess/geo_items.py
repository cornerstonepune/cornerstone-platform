"""What every geometry question kind shares (ADR 0244): the named mistakes a wrong option is built from, and the
helpers that make a tick, a number, a written answer and one `Item` of format "figure"."""

import hashlib
import json
import random
from collections.abc import Callable
from typing import Any

from engine.assess import shape_solids as V
from engine.assess.items import Item, Response, item

# The mistakes these questions are built to catch: code -> (name, how it shows). Seeded into misconceptions.json.
MISTAKES: dict[str, tuple[str, str]] = {
    "M_GEO_VISIBLE_FACES": (
        "Counts only what can be seen",
        "Counts the faces, edges or corners in view and misses the hidden ones: a cube has 3 faces.",
    ),
    "M_GEO_EDGE_VERTEX_SWAP": (
        "Mixes up edges and vertices",
        "Gives the number of edges when asked for vertices, or the other way round.",
    ),
    "M_GEO_PRISM_PYRAMID": ("Mixes up prisms and pyramids", "Calls a prism a pyramid or a pyramid a prism."),
    "M_GEO_PRISM_SIDE_NAME": (
        "Names a prism by a side face",
        "Names a prism by its rectangle sides instead of the shape of its ends.",
    ),
    "M_GEO_2D_FOR_3D": (
        "Gives a flat shape's name to a solid",
        "Calls a sphere a circle, a cube a square, a cylinder a rectangle.",
    ),
    "M_GEO_APEX_MISSED": (
        "Misses the top corner of a pyramid",
        "Counts only the base's corners: a square-based pyramid has 4 vertices.",
    ),
    "M_GEO_PRISM_EDGES_ENDS": (
        "Counts only the ends' edges",
        "Counts the edges round the two ends and misses the ones joining them.",
    ),
    "M_GEO_CURVED_FLAT": (
        "Mixes up curved and flat surfaces",
        "Says a cylinder or cone has no curved surface, or a cube has one.",
    ),
    "M_GEO_FACE_SHAPE": (
        "Names the wrong shape for a face",
        "Says a rectangle face is a square, or a triangle face is a square.",
    ),
    "M_GEO_SIX_SQUARES": (
        "Thinks any six squares make a cube",
        "Says a shape of six joined squares folds into a cube when two would overlap.",
    ),
    "M_GEO_NET_SHAPE": (
        "Names the wrong solid for a net",
        "Mixes up the net of a prism and a pyramid, or a cylinder and a cone.",
    ),
    "M_GEO_NET_COUNT": (
        "Does not match faces to the net",
        "Picks a net with the wrong number of faces for the solid.",
    ),
    "M_SYM_VERTICAL_ONLY": (
        "Finds only the up-down line",
        "Finds the vertical line of symmetry and misses the others.",
    ),
    "M_SYM_MISSES_DIAGONAL": (
        "Misses diagonal lines of symmetry",
        "Finds the vertical and horizontal lines and misses the diagonals.",
    ),
    "M_SYM_RECT_DIAGONAL": (
        "Thinks a rectangle folds on its diagonal",
        "Counts a rectangle's diagonals as lines of symmetry: says 4.",
    ),
    "M_SYM_SIDES_COUNT": (
        "Counts sides, not lines",
        "Gives the number of sides of a shape that is not regular as its lines of symmetry.",
    ),
    "M_SYM_ANY_LINE": (
        "Thinks any halving line is a line of symmetry",
        "Says a line that cuts a shape in two equal areas is a line of symmetry when the halves do not match.",
    ),
    "M_SYM_DIRECTION": (
        "Mixes up vertical and horizontal",
        "Calls an up-down line horizontal, or a side-to-side line vertical.",
    ),
    "M_ANG_ARM_LENGTH": (
        "Judges an angle by its arms",
        "Says the angle with longer arms is bigger, whatever the turn between them.",
    ),
    "M_ANG_ACUTE_OBTUSE": (
        "Mixes up acute and obtuse",
        "Calls an angle less than a right angle obtuse, or one more than a right angle acute.",
    ),
    "M_ANG_RIGHT_NAME": ("Does not see a right angle", "Calls a right angle acute or obtuse."),
    "M_ANG_TURN_COUNT": (
        "Miscounts right angles in a turn",
        "Counts one right angle too few or too many in a turn.",
    ),
    "M_ANG_TURN_LEFT": (
        "Gives the turn, not what is left",
        "Gives the size of the turn made when asked how far is left to face the start.",
    ),
    "M_ANG_ESTIMATE_SIDE": (
        "Estimates on the wrong side of a right angle",
        "Picks an estimate more than 90 degrees for an acute angle, or less for an obtuse one.",
    ),
    "M_OE_FIRST_DIGIT": (
        "Judges odd or even by the first digit",
        "Looks at the hundreds digit, not the ones digit: 416 is odd.",
    ),
    "M_OE_ODD_PLUS_ODD": ("Thinks odd + odd is odd", "Says the sum of two odd numbers is odd."),
    "M_OE_RULE_SWAP": (
        "Mixes up the odd and even rules",
        "Gives odd where the rule gives even, or even where it gives odd.",
    ),
    "M_OE_LARGEST_ODD": (
        "Makes the largest number, not the largest odd one",
        "Orders the digits largest first and forgets the last must be odd.",
    ),
    "M_PAT_STEP_OFF": (
        "Adds the wrong step",
        "Continues a pattern with a step one more or one less than its rule.",
    ),
    "M_PAT_DIRECTION": ("Continues a falling pattern upwards", "Adds the step when the numbers go down."),
    "M_PAT_STEP_FOR_TERM": (
        "Gives the step for the next term",
        "Writes what is added each time instead of the next number.",
    ),
}

Kind = Callable[[random.Random, str, str], Item]


def tick(
    rid: str, answer: str, wrong: dict[str, str], extra: list[str], rng: random.Random, label: str = ""
) -> Response:
    """A tick answer: the right option, one wrong option per named mistake, and plain extras, shuffled."""
    opts = [answer] + [w for w in wrong.values() if w != answer]
    for e in extra:
        if e not in opts:
            opts.append(e)
    pairs = [
        ("yes", "no"),
        ("odd", "even"),
        ("true", "false"),
        ("vertical", "horizontal"),
        ("prism", "pyramid"),
        ("less", "more"),
        ("acute", "right", "obtuse"),
        ("always", "sometimes", "never"),
    ]
    fixed = next((p for p in pairs if set(opts) <= set(p)), None)
    if fixed:  # words that come as a set keep their usual order, on every question
        opts = [o for o in fixed if o in opts]
    elif not all(len(o) == 1 for o in opts):  # letters stay A, B, C; anything else is shuffled
        rng.shuffle(opts)
    else:
        opts.sort()
    return Response(
        rid,
        "tick",
        answer,
        options=opts,
        label=label,
        misconceptions={c: w for c, w in wrong.items() if w != answer},
    )


def num(rid: str, answer: int, wrong: dict[str, int] | None = None, label: str = "") -> Response:
    return Response(
        rid,
        "digits",
        str(answer),
        cells=len(str(answer)),
        label=label,
        misconceptions={c: w for c, w in (wrong or {}).items() if w != answer and w >= 0},
    )


def written(rid: str, rubric: str, label: str = "") -> Response:
    return Response(rid, "text", None, rubric=rubric, label=label)


Fig = dict[str, Any]  # one picture's spec: {"draw": <drawer>, ...}


def make(
    template: str, rung: str, stem: str, figures: list[Fig], responses: list[Response], **spec: Any
) -> Item:
    """The question's key is its words, its pictures and its options in any order: one question shuffled is not two."""
    it = item(
        template, rung, "Conceptual", "figure", stem, {"figures": figures, **spec}, responses, working_lines=0
    )
    same = json.dumps(
        [stem, figures, sorted((r.rid, sorted(r.options), r.answer) for r in responses)],
        sort_keys=True,
        default=str,
    )
    it.item_id = (
        f"{template}-{hashlib.sha1(f'{template}|{same}'.encode()).hexdigest()[:8]}"  # as items' own ids
    )
    return it


NAMES = {
    "cube": "cube",
    "cuboid": "cuboid",
    "triangular_prism": "triangular prism",
    "pentagonal_prism": "pentagonal prism",
    "hexagonal_prism": "hexagonal prism",
    "octagonal_prism": "octagonal prism",
    "square_pyramid": "square-based pyramid",
    "triangular_pyramid": "tetrahedron",
    "pentagonal_pyramid": "pentagon-based pyramid",
    "hexagonal_pyramid": "hexagon-based pyramid",
    "cylinder": "cylinder",
    "cone": "cone",
    "sphere": "sphere",
}
FLAT_TWIN = {
    "cube": "square",
    "cuboid": "rectangle",
    "sphere": "circle",
    "cylinder": "rectangle",
    "cone": "triangle",
}
PRISMS = ["triangular_prism", "pentagonal_prism", "hexagonal_prism", "octagonal_prism", "cube", "cuboid"]
PYRAMIDS = ["square_pyramid", "triangular_pyramid", "pentagonal_pyramid", "hexagonal_pyramid"]
TURNS = [0, 15, 30, 200, 250, 300]


def solid_pic(name: str, rng: random.Random, **kw: Any) -> Fig:
    f: Fig = {"draw": "solid", "solid": name, **kw}
    if name in V.SOLIDS and rng.random() < 0.5:
        f["yaw"] = rng.choice([22, 28, 35, 40])
    return f
