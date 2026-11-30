# Learning-map research (research subagent, 2026-11-30)

[V] fetched; [S] search snippets; [U] unverified/memory.

## 1. Machine-readable curriculum & concept graphs
- NGSS (WestEd/Achieve): no official JSON/API; PDFs by DCI. "NGSS Public License" for education entities; commercial reuse unclear; DCI text © National Academies. Unofficial scraped JSON https://glama.ai/mcp/servers/@Sallvainian/NGSS-MCP [S], licence not clean. NSTA Atlas of the Three Dimensions is a © book, not data.
- ASN (D2L): RDF/JSON-LD, SKOS; no licence statement; dormant since ~2014 [V]. Unreliable.
- Learning Commons Knowledge Graph (strongest US find) [V]: US academic standards incl. Science download, crosswalks, Math Coherence Map (prereq edges, maths only), Eedi Misconceptions Graph (maths), OpenSciEd curriculum (NGSS-aligned K-8 + HS, GATED). nodes.jsonl + relationships.jsonl, REST API, MCP server. Code MIT; open datasets CC BY 4.0 / CC0. https://docs.learningcommons.org/knowledge-graph/datasets/introduction ; https://github.com/learning-commons-org/knowledge-graph . Gap: no science coherence map.
- UK: GOV.UK content API returns publication JSON [S]. Oak National Academy Curriculum API [V] — best UK structured source: science KS1-4, units with threads, "why this, why now", PRIOR KNOWLEDGE REQUIREMENTS, NC links, lesson sequence; bulk JSON; API key; Open Government Licence. https://open-api.thenational.academy/docs/about-oaks-data/content-coverage
- India (NCERT / NCF-SE 2023 / CBSE): nothing machine-readable. CBSE Learning Standards Science IX-X PDF https://cbseacademic.nic.in/cbe/documents/Learning_Standards_Science.pdf ; NCERT learning outcomes I-VIII https://cbseacademic.nic.in/cbe/learning-framework.html ; Meghalaya "Coded Learning Outcomes" PDF https://ssa.megeducation.gov.in/Document/Publications/Coded_Learning_Outcomes_MAR_2021_EDITION.pdf ; NCF-SE 2023 https://dsel.education.gov.in/sites/default/files/update/ncf_2023.pdf . Extract into seeded rows by hand.
- Khan Academy: no public prerequisite graph. OpenStax: no official API; licence varies per title (CC BY vs CC BY-NC-SA) [V] — check per title. CK-12: concept map with EIDs, no public API, CC BY-NC 3.0 [U].
- Wikidata CC0 (use), DBpedia CC BY-SA, ConceptNet CC BY-SA (ShareAlike contaminates derived data; avoid). Good for entity identity and has-part cross-links, useless for grade/difficulty.
- Dynamic Learning Maps / ATLAS (KU): science map not public. AAAS Project 2061 Atlas of Science Literacy: © print, Strand Map Service dead. AAAS misconception item bank now at BSCS https://assess.bscs.org/science/ — >1,000 free items, distractors tagged to misconceptions, login, no API. Driver et al. Making Sense of Secondary Science — © book, human reference only.

## 2. LLM concept-map / KG research 2023–26
- Zhai 2025 systematic review (28 studies) https://arxiv.org/abs/2509.14554 [V]: validity and classroom integration are the open problems.
- Yang et al. 2025 https://arxiv.org/abs/2504.08856 ; MDPI MAKE 7(3):103 — "outputs still require expert revision".
- Graphusion https://arxiv.org/abs/2407.10794 — entities 2.92/3, RELATIONS 2.37/3: relations are the weak link.
- Prereq benchmarks: https://ai-for-edu.github.io/Evaluating-Large-Language-Models-with-Educational-Knowledge-Graphs-on-Prerequisite-Relationships ; https://arxiv.org/abs/2507.18479
- AlRabah 2026 https://www.arxiv.org/abs/2602.17111 — grounds extraction in TEACHING ORDER with two typed edges (depends-on, part-of). Pattern to copy.
- Google Learn Your Way (arXiv 2509.13348) [V]: (1) re-level + personalise source text; (2) transform into slides/narration/mind map/immersive text with embedded questions. Rubric: Accuracy, Coverage, Emphasis, Engagement, Cognitive load, Active learning, Metacognition, Motivation, Adaptability, Clarity (3 raters ≥0.90). RCT n=60 retention +11 pts. Generated images were the weakest component.
- LearnLM pedagogy paper https://arxiv.org/abs/2407.12687 . Open-source: Paper2CMap, SonyCSLParis/concept_map, llmgraph — none prerequisite-aware or K-12.
- Synthesis: sub-concept extraction reliable; prerequisite DIRECTION is the failure mode; grounding in an existing teaching sequence cuts errors most; expert revision always required.

## 3. Pedagogy frameworks → authoring-spec fields
- NGSS 3-D: every node tagged with a DCI, ≥1 SEP (what the learner DOES), ≥1 CCC (the cross-link lens: systems, energy & matter, patterns, cause/effect, scale, structure/function, stability/change). CCCs = natural cross-science edge labels.
- 5E (BSCS): Engage/Explore/Explain/Elaborate/Evaluate; the 3D resource belongs in Explore, not Explain.
- POE (White & Gunstone 1992): a prediction prompt before every manipulation; the prediction–observation gap is where the misconception shows.
- Productive failure (Kapur 2008, 2016): open problem before instruction.
- Harlen's Big Ideas (2015, free PDF) https://www.azed.gov/sites/default/files/media/WorkingwithBigIdeasofScienceEducation-onlineJulyfinal.pdf — 10 ideas of science + 4 about science; use as the expansion CEILING so the map stops drifting into trivia.
- UbD: enduring understanding + essential question + evidence before activities.
- SOLO (Biggs & Collis) grades connectedness (unistructural → multistructural → relational → extended abstract) — fits Easy/Medium/Hard/Advance better than Bloom.
- Learning by questioning: Singh, Shaikh & Haydock 2019, "Understanding student questioning", Cultural Studies of Science Education 14:643–697, DOI 10.1007/s11422-018-9866-0; thesis https://www.hbcse.tifr.res.in/academic/graduate-school/phd-projects/gsa210-gurinder-singh-thesis-june-2020-final.pdf . Indian classroom talk is teacher/textbook-question driven; students pursue own questions only outside class. Spec field: 2–3 STUDENT-ASKABLE questions + a "what you should notice" line per node.

## 4. Approve-then-produce workflows
- Oak Aila (MIT, TS Turborepo, Next.js, Prisma/pgvector, GPT-4o) https://github.com/oaknational/oak-ai-lesson-assistant [V]. Plan sections: lesson details, lesson outcome, learning cycle outcomes, prior knowledge, key learning points, misconceptions, keywords, starter quiz, learning cycles, exit quiz. UX: skeleton first → RAG offers similar Oak lessons as anchor → sections filled one at a time as JSON patches in chat → per-output "modify" chips → async moderation agent → downloads only when all sections complete; "no one-click full lesson" is a stated principle. LLM-as-judge against a pedagogy rubric; evals open (oak-ai-autoeval-tools). https://www.gov.uk/algorithmic-transparency-records/oak-national-academy-aila-oaks-ai-lesson-assistant
- MagicSchool, Brisk, Curipod, Toddle: "draft then edit"; none section-gated.
- Pattern to adopt: section-gated, schema-typed JSON patches, retrieval anchor chosen by the educator, one-line modify affordances, approval state per section stored.

## 5. Packaging & interoperability
- xAPI 2.0 = IEEE 9274.1.1-2023; cmi5 = launch profile; SCORM legacy. LTI 1.3 Advantage; QTI 3.0.1.
- H5P: semantics.json + library.json + h5p.json; no official 3D type (RealityBox third-party https://github.com/rwth-acis/h5p-realitybox). Verdict: sensible WRAPPER (quiz/column around a model-viewer iframe), gives xAPI for free, not the 3D runtime.
- 3D-aware standards unfinished: CEN CWA 18006:2023 (glTF + IEEE 1589), ETSI GR CIM 052 (2025). Practical: glTF 2.0 + own annotation JSON (hotspot → node id → "notice" prompt), <model-viewer>/WebXR, xAPI out, LTI 1.3 in.

## Recommendation
Ground "expand the topic" in: (1) Oak Curriculum API (OGL; only open structured science progression with explicit prerequisites — teaching order cuts prerequisite hallucination); (2) Learning Commons KG (CC BY/CC0; OpenSciEd if gated access granted); (3) NGSS DCI/SEP/CCC structure as the edge vocabulary; (4) AAAS/BSCS misconception bank + Driver et al. as a HUMAN-CURATED misconception vocabulary the model picks from, never invents (seed a reviewed subset); (5) Wikidata for entity identity and has-part cross-links only. Skip ASN, CK-12, ConceptNet/DBpedia, Khan, DLM; NCERT extracted by hand into seeds (it is the school's truth order).
Frameworks: NGSS 3-D tagging; POE inside 5E-Explore ("what to notice" required field); SOLO for difficulty with Harlen's Big Ideas as the expansion ceiling; plus Singh et al.'s student-askable questions.
Unverified: NGSS commercial clause; Oak API field list; Learning Commons science download contents; OpenStax per-title licences; BSCS terms; H5P 3D status after 2024.
