# Handoff: Studio Start page fits live data (10 Dec 2026)

- Live probe at 1440 after PR 1489: Studio home 12/12, Start 11/12 (P3). Live strand names ("Geometry and Measure · Geometrical reasoning, shapes and measurements") wrapped at 20rem, making 4 rows 54 px and the strands table cramped; the "At this grade" line ("Grade 1 uses Stage 1 + Stage 2 (84 statements)") spilled past 20rem.
- Fix: Strand 38rem nowrap (longest live strand measures 35.2rem with padding), Codes nowrap, At this grade 26rem (longest live 22.5rem). Both tables still fit the 1304 px content box.
- Next: re-probe /setup/curriculum/studio/start on live after deploy. Longer strand names in other subjects would wrap again; widths are measured from live maths only.
