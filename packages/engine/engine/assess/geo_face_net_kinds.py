"""3D shape questions, G3 (ADR 0244): the shapes of a solid's faces, and nets."""

import random

from engine.assess import shape_nets as N
from engine.assess import shape_solids as V
from engine.assess.geo_items import NAMES, make, solid_pic, tick, written
from engine.assess.items import Item, Response

# ------------------------------------------------------------------------------- G3: shapes of faces (new, 4Gg.05)


def g3_face_shapes(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        want = rng.choice(["circle", "square", "triangle"])
        has = {
            "circle": ["cylinder", "cone"],
            "square": ["cube", "square_pyramid"],
            "triangle": ["square_pyramid", "triangular_prism"],
        }[want]
        right = rng.choice(has)
        wrong = {
            "circle": {"M_GEO_2D_FOR_3D": "sphere"},
            "square": {"M_GEO_FACE_SHAPE": "cylinder"},
            "triangle": {"M_GEO_FACE_SHAPE": "cube"},
        }[want]
        return make(
            "G3.3D.HAS_FACE",
            rung,
            f"Which 3D shape has a {want} face?",
            [],
            [tick("ans", NAMES[right], wrong, ["cuboid"], rng)],
            face=want,
        )
    if level == "Medium":
        name = rng.choice(
            ["cuboid", "triangular_prism", "square_pyramid", "pentagonal_prism", "hexagonal_prism", "cube"]
        )
        _, faces = V.SOLIDS[name]()
        f = solid_pic(name, rng)
        k = rng.choice(V.visible_faces(f))
        f["shade"] = [k]
        fs = V.face_shapes(name)
        n = len(faces[k])
        shape = {3: "triangle", 5: "pentagon", 6: "hexagon"}.get(n)
        if shape is None:
            shape = "square" if name == "cube" or (name == "square_pyramid" and k == 0) else "rectangle"
        return make(
            "G3.3D.SHADED",
            rung,
            "Name the shape of the shaded face.",
            [f],
            [
                tick(
                    "ans",
                    shape,
                    {"M_GEO_FACE_SHAPE": "square" if shape != "square" else "rectangle"},
                    ["circle", "triangle", "pentagon"],
                    rng,
                )
            ],
            face=k,
            faces_of=sorted(fs),
        )
    if level == "Hard":
        face = rng.choice(["triangle", "square", "rectangle"])
        cands = rng.sample(
            [
                "cube",
                "cuboid",
                "triangular_prism",
                "triangular_pyramid",
                "hexagonal_prism",
                "square_pyramid",
                "pentagonal_prism",
                "pentagonal_pyramid",
            ],
            5,
        )
        rs: list[Response] = []
        for i, c in enumerate(cands):
            yes = face in V.face_shapes(c)
            rs.append(
                tick(
                    f"s{i}",
                    "yes" if yes else "no",
                    {"M_GEO_FACE_SHAPE": "no" if yes else "yes"},
                    [],
                    rng,
                    label=NAMES[c],
                )
            )
        return make(
            "G3.3D.FACE_BELONGS",
            rung,
            f"This face is a {face}. Could it be a face of each shape? Tick yes or no.",
            [
                {
                    "draw": "polygon",
                    "shape": {
                        "triangle": "equilateral_triangle",
                        "square": "square",
                        "rectangle": "rectangle",
                    }[face],
                    "size": 60,
                }
            ],
            rs,
            face=face,
        )
    q = rng.choice(
        [
            (
                "Can a 3D shape have only 2 flat faces? Explain.",
                "Yes: a cylinder has 2 flat circle faces and a curved surface.",
            ),
            (
                "Does every face of a prism have to be a rectangle? Explain.",
                "No: the two ends can be any shape, e.g. triangles; the sides are rectangles.",
            ),
            (
                "A pyramid has a hexagon base. What shape are its other faces, and how many? Explain.",
                "6 triangles, one on each side of the hexagon.",
            ),
        ]
    )
    return make("G3.3D.FACE_REASON", rung, q[0], [], [written("why", q[1])], ask=q[0])


# ------------------------------------------------------------------------------------- G3: nets (new, 4Gg.06)

NET_OPTIONS = [
    "cuboid",
    "triangular_prism",
    "square_pyramid",
    "tetrahedron",
    "cylinder",
    "cone",
    "hexagonal_prism",
]
NET_MIX = {
    "cuboid": "cube",
    "triangular_prism": "square-based pyramid",
    "square_pyramid": "triangular prism",
    "tetrahedron": "square-based pyramid",
    "cylinder": "cone",
    "cone": "cylinder",
    "hexagonal_prism": "hexagon-based pyramid",
}


def g3_nets(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        good = rng.random() < 0.5
        i = rng.randrange(len(N.CUBE_NETS if good else N.NOT_CUBE_NETS))
        return make(
            "G3.NET.CUBE_YN",
            rung,
            "Will this net fold to make a cube?",
            [{"draw": "net", "net": f"{'cube' if good else 'not_cube'}:{i}", "size": 110}],
            [
                tick(
                    "ans",
                    "yes" if good else "no",
                    {"M_GEO_SIX_SQUARES": "yes"} if not good else {},
                    ["no"],
                    rng,
                )
            ],
        )
    if level == "Medium":
        n = rng.choice(NET_OPTIONS)
        ans = N.NET_FOLDS[n]
        return make(
            "G3.NET.NAME",
            rung,
            "What 3D shape does this net make?",
            [{"draw": "net", "net": n}],
            [tick("ans", ans, {"M_GEO_NET_SHAPE": NET_MIX[n]}, ["cube", "sphere"], rng)],
        )
    if level == "Hard":
        target = rng.choice(["triangular_prism", "square_pyramid", "cube", "cuboid", "cylinder"])
        decoys = {
            "triangular_prism": ["square_pyramid", "tetrahedron"],
            "square_pyramid": ["triangular_prism", "pyramid_wrong:4,3"],
            "cube": [
                "not_cube:%d" % rng.randrange(len(N.NOT_CUBE_NETS)),
                "not_cube:%d" % rng.randrange(len(N.NOT_CUBE_NETS)),
            ],
            "cuboid": ["triangular_prism", "not_cube:%d" % rng.randrange(len(N.NOT_CUBE_NETS))],
            "cylinder": ["cone", "triangular_prism"],
        }[target]
        right = f"cube:{rng.randrange(len(N.CUBE_NETS))}" if target == "cube" else target
        nets = [right] + decoys
        if len(set(nets)) < 3:
            raise RuntimeError("two of the options are the same net: draw again")
        rng.shuffle(nets)
        tags = "ABC"
        ans = tags[nets.index(right)]
        code = "M_GEO_SIX_SQUARES" if target == "cube" else "M_GEO_NET_SHAPE"
        figs = [{"draw": "net", "net": n, "tag": t, "size": 100} for n, t in zip(nets, tags, strict=True)]
        return make(
            "G3.NET.CHOOSE",
            rung,
            f"Which net makes a {NAMES.get(target, target)}?",
            figs,
            [tick("ans", ans, {code: tags[(nets.index(right) + 1) % 3]}, list(tags), rng)],
            target=target,
        )
    if rng.random() < 0.5:
        bad = rng.randrange(len(N.NOT_CUBE_NETS))
        goods = rng.sample(range(len(N.CUBE_NETS)), 3)
        nets = [f"cube:{g}" for g in goods] + [f"not_cube:{bad}"]
        rng.shuffle(nets)
        ans = "ABCD"[nets.index(f"not_cube:{bad}")]
        figs = [{"draw": "net", "net": n, "tag": t, "size": 90} for n, t in zip(nets, "ABCD", strict=True)]
        return make(
            "G3.NET.ODD_OUT",
            rung,
            "Three of these nets make a cube. Which one does not?",
            figs,
            [tick("ans", ans, {}, list("ABCD"), rng)],
        )
    n, drawn = rng.choice([(5, 4), (6, 5), (4, 3), (5, 6)])
    names = {4: "square", 5: "pentagon", 6: "hexagon"}
    return make(
        "G3.NET.WHY_NOT",
        rung,
        f"Arnold says this net makes a {names[n]}-based pyramid. Explain why it will not.",
        [{"draw": "net", "net": f"pyramid_wrong:{n},{drawn}"}],
        [
            written(
                "why",
                f"A {names[n]} has {n} sides, so the pyramid needs {n} triangles; this net has {drawn}.",
            )
        ],
        base=n,
        triangles=drawn,
    )
