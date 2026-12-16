"""3D shape questions, G2 and G3 (ADR 0244): naming solids, and counting faces, edges and vertices."""

import random

from engine.assess import shape_solids as V
from engine.assess.geo_items import FLAT_TWIN, NAMES, PRISMS, PYRAMIDS, make, num, solid_pic, tick, written
from engine.assess.items import Item

# ---------------------------------------------------------------------------------- G2: names 3D shapes (0506)

OBJECTS = {
    "ball": "sphere",
    "orange": "sphere",
    "tin": "cylinder",
    "pipe": "cylinder",
    "candle": "cylinder",
    "shoe box": "cuboid",
    "brick": "cuboid",
    "book": "cuboid",
    "dice": "cube",
    "sugar cube": "cube",
    "ice-cream cone": "cone",
    "birthday hat": "cone",
    "tent": "triangular_prism",
}


def g2_name_solid(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        if rng.random() < 0.5:
            name = rng.choice(["cube", "cuboid", "cylinder", "cone", "sphere"])
            wrong = {"M_GEO_2D_FOR_3D": FLAT_TWIN[name]}
            extra = rng.sample(
                [NAMES[n] for n in ("cube", "cuboid", "cylinder", "cone", "sphere") if n != name], 2
            )
            return make(
                "G2.3D.NAME",
                rung,
                "Name this 3D shape.",
                [solid_pic(name, rng)],
                [tick("ans", NAMES[name], wrong, extra, rng)],
            )
        obj = rng.choice([o for o in OBJECTS if OBJECTS[o] != "triangular_prism"])
        name = OBJECTS[obj]
        extra = rng.sample(
            [NAMES[n] for n in ("cube", "cuboid", "cylinder", "cone", "sphere") if n != name], 2
        )
        return make(
            "G2.3D.OBJECT",
            rung,
            f"A {obj} is the shape of which 3D shape?",
            [],
            [tick("ans", NAMES[name], {"M_GEO_2D_FOR_3D": FLAT_TWIN[name]}, extra, rng)],
            obj=obj,
        )
    if level == "Medium":
        name = rng.choice(PRISMS[:4] + PYRAMIDS)
        ans = "prism" if name in PRISMS else "pyramid"
        other = "pyramid" if ans == "prism" else "prism"
        return make(
            "G2.3D.PRISM_PYRAMID",
            rung,
            "Is this shape a prism or a pyramid?",
            [solid_pic(name, rng)],
            [tick("ans", ans, {"M_GEO_PRISM_PYRAMID": other}, [], rng)],
        )
    if level == "Hard":
        if rng.random() < 0.6:
            name = rng.choice(PRISMS[:4])
            end = name.split("_")[0]
            return make(
                "G2.3D.PRISM_END",
                rung,
                "Name this prism by the shape of its ends.",
                [solid_pic(name, rng)],
                [
                    tick(
                        "ans",
                        f"{end} prism",
                        {
                            "M_GEO_PRISM_SIDE_NAME": "rectangular prism",
                            "M_GEO_PRISM_PYRAMID": f"{end} pyramid",
                        },
                        [
                            f"{e} prism"
                            for e in ("triangular", "pentagonal", "hexagonal", "octagonal")
                            if e != end
                        ][:1],
                        rng,
                    )
                ],
            )
        clue = rng.choice(
            [
                (
                    "I have 6 faces and all of them are squares.",
                    "cube",
                    {"M_GEO_2D_FOR_3D": "square", "M_GEO_FACE_SHAPE": "cuboid"},
                ),
                ("I have 6 faces and they are all rectangles.", "cuboid", {"M_GEO_FACE_SHAPE": "cube"}),
                (
                    "I have one curved surface and no flat faces.",
                    "sphere",
                    {"M_GEO_2D_FOR_3D": "circle", "M_GEO_CURVED_FLAT": "cylinder"},
                ),
                (
                    "I have 2 flat circle faces and one curved surface.",
                    "cylinder",
                    {"M_GEO_CURVED_FLAT": "cone"},
                ),
                (
                    "I have 1 flat circle face, one curved surface and a point.",
                    "cone",
                    {"M_GEO_CURVED_FLAT": "cylinder"},
                ),
                (
                    "I have a square base and 4 triangle faces that meet at a point.",
                    "square-based pyramid",
                    {"M_GEO_PRISM_PYRAMID": "cube"},
                ),
                (
                    "I have 2 triangle faces and 3 rectangle faces.",
                    "triangular prism",
                    {"M_GEO_PRISM_PYRAMID": "tetrahedron"},
                ),
            ]
        )
        return make(
            "G2.3D.RIDDLE",
            rung,
            f'"{clue[0]} What am I?"',
            [],
            [tick("ans", clue[1], clue[2], ["cuboid", "cone"], rng)],
            clue=clue[0],
        )
    a, b = rng.sample(
        ["cube", "cuboid", "cylinder", "cone", "sphere", "square_pyramid", "triangular_prism"], 2
    )
    return make(
        "G2.3D.COMPARE",
        rung,
        f"Write two ways in which a {NAMES[a]} and a {NAMES[b]} are different.",
        [solid_pic(a, rng, tag="A"), solid_pic(b, rng, tag="B")],
        [
            written(
                "how",
                f"Two true differences, e.g. number or shape of faces, curved or flat, a point: {NAMES[a]} vs {NAMES[b]}.",
            )
        ],
    )


# ------------------------------------------------------------------- G2 + G3: faces, edges, vertices (N005, new)


def g2_count_parts(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        name = rng.choice(
            ["cube", "cuboid", "cylinder", "cone", "sphere", "square_pyramid", "triangular_prism"]
        )
        ans = "yes" if name in V.CURVED else "no"
        return make(
            "G2.3D.CURVED",
            rung,
            "Does this shape have a curved surface?",
            [solid_pic(name, rng)],
            [tick("ans", ans, {"M_GEO_CURVED_FLAT": "no" if ans == "yes" else "yes"}, [], rng)],
        )
    if level == "Medium":
        name = rng.choice(PYRAMIDS)
        c = V.counts(name)
        return make(
            "G2.3D.PYR_VERTS",
            rung,
            f"How many vertices does this {NAMES[name]} have?",
            [solid_pic(name, rng)],
            [
                num(
                    "ans",
                    c["vertices"],
                    {"M_GEO_APEX_MISSED": c["vertices"] - 1, "M_GEO_EDGE_VERTEX_SWAP": c["edges"]},
                )
            ],
        )
    if level == "Hard":
        name = rng.choice(["cube", "cuboid", "triangular_prism", "square_pyramid"])
        if rng.random() < 0.5:
            return _table_item("G2.3D.TABLE", rung, name, rng)
        shapes = V.face_shapes(name)
        rs = [
            num(k, v, {"M_GEO_VISIBLE_FACES": max(1, v // 2)}, label=f"{k} faces")
            for k, v in sorted(shapes.items())
        ]
        return make(
            "G2.3D.FACE_SHAPES",
            rung,
            "How many faces of each shape does this solid have?",
            [solid_pic(name, rng)],
            rs,
        )
    if rng.random() < 0.5:
        name = rng.choice(["pentagonal_prism", "hexagonal_prism", "octagonal_prism"])
        c = V.counts(name)
        n = c["vertices"] // 2
        return make(
            "G2.3D.BIG_EDGES",
            rung,
            f"How many edges does this {NAMES[name]} have?",
            [solid_pic(name, rng)],
            [
                num(
                    "ans",
                    c["edges"],
                    {"M_GEO_PRISM_EDGES_ENDS": 2 * n, "M_GEO_EDGE_VERTEX_SWAP": c["vertices"]},
                )
            ],
        )
    k = rng.choice([2, 3, 4, 5])
    return make(
        "G2.3D.FRAMES",
        rung,
        f"A cube frame is made with sticks for edges and clay balls for vertices. How many sticks and how many"
        f" clay balls are needed for {k} cube frames?",
        [solid_pic("cube", rng)],
        [
            num("sticks", 12 * k, {"M_GEO_EDGE_VERTEX_SWAP": 8 * k, "M_GEO_VISIBLE_FACES": 9 * k}, "sticks"),
            num(
                "balls", 8 * k, {"M_GEO_EDGE_VERTEX_SWAP": 12 * k, "M_GEO_VISIBLE_FACES": 7 * k}, "clay balls"
            ),
        ],
        frames=k,
    )


def _table_item(
    template: str, rung: str, name: str, rng: random.Random, hide: list[str] | None = None
) -> Item:
    c = V.counts(name)
    hide = hide or ["faces", "edges", "vertices"]
    wrong = {
        "faces": {"M_GEO_VISIBLE_FACES": 3 if name in ("cube", "cuboid") else c["faces"] - 2},
        "edges": {
            "M_GEO_EDGE_VERTEX_SWAP": c["vertices"],
            "M_GEO_VISIBLE_FACES": c["edges"] - (3 if c["edges"] > 8 else 2),
        },
        "vertices": {"M_GEO_EDGE_VERTEX_SWAP": c["edges"], "M_GEO_VISIBLE_FACES": c["vertices"] - 1},
    }
    rs = [num(k, c[k], wrong[k], label=k) for k in ("faces", "edges", "vertices") if k in hide]
    given = {k: c[k] for k in ("faces", "edges", "vertices") if k not in hide}
    stem = f"Complete for this {NAMES[name]}: faces, edges and vertices."
    if given:
        stem = (
            f"This {NAMES[name]} has "
            + ", ".join(f"{v} {k}" for k, v in given.items())
            + ". Fill in the rest."
        )
    return make(template, rung, stem, [solid_pic(name, rng)], rs, shape=name)


def g3_count_parts(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        part, words = rng.choice(
            [
                ("vertex", "A corner where edges meet is called a"),
                ("edge", "The line where two faces meet is called an"),
                ("face", "A flat surface of a 3D shape is called a"),
            ]
        )
        return make(
            "G3.3D.PART_WORD",
            rung,
            f"{words} ___.",
            [solid_pic(rng.choice(["cube", "cuboid", "square_pyramid"]), rng)],
            [
                tick(
                    "ans",
                    part,
                    {"M_GEO_EDGE_VERTEX_SWAP": "edge" if part == "vertex" else "vertex"},
                    ["face", "edge", "vertex"],
                    rng,
                )
            ],
            part=part,
        )
    if level == "Medium":
        name = rng.choice(["cuboid", "triangular_pyramid", "triangular_prism", "square_pyramid", "cube"])
        part = rng.choice(["faces", "edges", "vertices"])
        return _table_item("G3.3D.COUNT", rung, name, rng, hide=[part])
    if level == "Hard":
        name = rng.choice(
            [
                "triangular_prism",
                "pentagonal_prism",
                "hexagonal_prism",
                "pentagonal_pyramid",
                "hexagonal_pyramid",
            ]
        )
        hide = rng.sample(["faces", "edges", "vertices"], 2)
        return _table_item("G3.3D.TABLE", rung, name, rng, hide=hide)
    name = rng.choice(
        [
            "square_pyramid",
            "triangular_prism",
            "pentagonal_prism",
            "triangular_pyramid",
            "cube",
            "pentagonal_pyramid",
        ]
    )
    c = V.counts(name)
    others = [n for n in V.SOLIDS if V.counts(n) != c and n not in ("cuboid",)]
    near = {
        "square_pyramid": ("M_GEO_PRISM_PYRAMID", "triangular prism"),
        "triangular_prism": ("M_GEO_PRISM_PYRAMID", "square-based pyramid"),
        "pentagonal_prism": ("M_GEO_PRISM_PYRAMID", "pentagon-based pyramid"),
        "triangular_pyramid": ("M_GEO_PRISM_PYRAMID", "triangular prism"),
        "cube": ("M_GEO_FACE_SHAPE", "square-based pyramid"),
        "pentagonal_pyramid": ("M_GEO_PRISM_PYRAMID", "pentagonal prism"),
    }[name]
    return make(
        "G3.3D.WHICH",
        rung,
        f"Which shape has {c['faces']} faces, {c['edges']} edges and {c['vertices']} vertices?",
        [],
        [tick("ans", NAMES[name], {near[0]: near[1]}, [NAMES[rng.choice(others)]], rng)],
        shape=name,
    )
