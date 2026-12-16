# ADR 0244: Shape and pattern questions for G2 and G3, drawn and marked by code

Status: accepted (Nimish, 16 Dec 2026, thread "Build geometry question banks for G2 and G3": "I'm mostly agreeing with all of these,
the entire mapping and all, so you can do that ... just go ahead and build this out"; "tens, and hundreds of questions per level ...
so that even if every child needs to get different questions, that's possible"; "I don't have Claude API credits left")
Goal: none — proved by packages/engine/tests/test_geometry_bank.py
Screens: none (printed papers only)

## Context
Achal sir taught G2 (3D shapes; patterns and symmetry) and G3 (odd and even; symmetry; angles; 3D shapes and nets) and sent a
level sheet per topic with Easy / Medium / Hard / Advance examples, no textbook. An evaluation on 17 Dec covers these. Live on
16 Dec no maths question carried a picture, G3 had no angles or 3D objectives, and the shape objectives had no questions.

## Decision
1. **Fourteen skills, one per objective** (`geometry_kinds.SETS`, rungs R55–R68): G2 LO-G2-0506, N005, 0548, 0549, 0486; G3
   LO-G3-0939, 0947 and seven new objectives LO-G3-N037..N043 (odd/even by ones digit 3Nc.03; compare, name and estimate angles
   3Gg.10/4Gg.08; faces/edges/vertices 3Gg.05, face shapes 4Gg.05, nets 4Gg.06), placed by `lo_rewrites/G3.json`.
2. **Code draws every picture** (`assess/shape_pictures.py`, inline SVG): solids from their corner lists, so a picture and its
   count cannot disagree; nets checked by folding (11 of the 35 hexominoes fold to a cube); symmetry found from the cells.
3. **Code writes and marks every question** (`assess/geometry_kinds.py`, format `figure`): no model, no spend. Each wrong option
   comes from a named mistake (31 codes, `misconceptions.json`), and a ticked wrong option now names its mistake (`evaluate`).
   Drawn and explained answers (reflections, "why") are `text`: the educator marks them.
4. **Bank size is what the kind honestly allows.** `min_items` per level = 80% of the distinct questions a kind can make, at most
   100. "Name this shape" kinds stop at a few dozen; counting and angle kinds reach 100.
5. One question type `figure` ("question with a picture") covers them all, so one approval opens every shape question.

## Rejected
- Asking Gemini to write the questions: a model cannot be trusted to draw a net that folds, and code is free and exact.
- Raster images in the bank: SVG keeps the item a few KB and prints sharp.
