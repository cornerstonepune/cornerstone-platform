"""Seed JSON to tables.

Every write is an upsert keyed on the natural code, so running the loader twice changes
nothing. That property is the whole gate on Phase 0: if a second run moves a single row, the
registry cannot be trusted as the thing every assessment result joins to.
"""

import json
from typing import Any, LiteralString

from engine.core import (
    asks,
    db,
    english,
    frameworks,
    history,
    prompt_sheet,
    question_formats,
    register,
    settings,
    subject_map,
    topics,
    vocabulary,
)

SEED = settings.SEED

FRAMEWORK_TABLES = ("framework", "framework_statement", "objective_statement")
FILLED_TABLES = (
    "tenant",
    "registry_skill",
    "learning_objective",
    "learning_objective_skill",
    "activity",
    "activity_skill",
    "report_item",
    "level_rule",
    "misconception",
    "case_dimension",
    "taxonomy_case",
    "prompt",
    "config",
    "skill",
    "skill_level",
    "skill_mistake",
    "skill_registry_link",
    "skill_prerequisite",
    "subject",
    "topic",
    "question_type",
    "ask",
    "grade",
    "difficulty",
    "child_state",
)


def _text_array(values: list[Any]) -> list[str]:
    """The taxonomy mixes numbers and letters in one dimension (operand digits are 1..4 and N),
    so every allowed value is stored as text rather than forcing a type the source does not have."""
    return [str(v) for v in values]


def _tenant(conn: db.Conn) -> db.Id:
    slug = db.tenant_slug()
    conn.execute(
        "insert into tenant (slug, name) values (%s, %s) on conflict (slug) do nothing",
        (slug, "Cornerstone School, Pune"),
    )
    return db.one(conn, "select id from tenant where slug = %s", (slug,))["id"]


def _registry(conn: db.Conn, t: db.Id) -> None:
    """The whole skill map — all 14 domains, not the maths slice.

    `registry.json` is generated from the Skill Map Review artifact and never hand-edited; it
    carries the school's own learning objectives, activity plans (with their three-level mastery
    descriptors) and report-card lines alongside the skills (its traits are the setting `report.traits`, CP-27), because dropping them on
    import only means extracting them again later.
    """
    reg = json.loads((SEED / "registry.json").read_text())

    # The database keeps the first write of a curriculum record under whoever made it; the loader says it is the seed,
    # so the K2 upload can tell the system's words from a person's (the label is a setting, beside the upload's own).
    history.by(conn, json.loads((settings.SEED / "k2_sheet.json").read_text())["seed_label"])

    # 11k rows: `executemany` pipelines them, one statement per table instead of one round trip
    # per row. Loading the whole map takes seconds that way and minutes the other way, and the
    # loader runs three times in the test suite.
    def many(sql: LiteralString, rows: list[tuple[Any, ...]]) -> None:
        if rows:
            conn.cursor().executemany(sql, rows)

    domain_names = {d["code"]: d["name"] for d in reg["domains"]}
    many(
        "insert into registry_skill (tenant_id, code, domain, domain_name, strand, name, description, source,"
        " skill_type, pillar, ncf, cg, authored_by) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"
        " on conflict (tenant_id, code) do update set domain=excluded.domain, domain_name=excluded.domain_name,"
        " strand=excluded.strand, name=excluded.name, description=excluded.description,"
        " source=excluded.source, skill_type=excluded.skill_type, pillar=excluded.pillar,"
        " ncf=excluded.ncf, cg=excluded.cg, authored_by=excluded.authored_by, updated_at=now()",
        [
            (
                t,
                code,
                code.split(".")[0],
                domain_names.get(code.split(".")[0]),
                ".".join(code.split(".")[:2]),
                k["name"],
                k.get("desc", ""),
                k.get("src", ""),
                k.get("type", ""),
                k.get("pillar", ""),
                k.get("ncf", ""),
                k.get("cg", ""),
                k.get("by", ""),
            )
            for code, k in reg["skills"].items()
        ],
    )

    # a skill's milestones are its own, by band (CP-27 group 6: once the table `milestone`): a band the seed gives is set,
    # one it no longer gives is kept, and a skill whose milestones already read so is not written
    many(
        "update registry_skill set milestones = milestones || %s::jsonb, updated_at = now()"
        " where tenant_id = %s and code = %s and not milestones @> %s::jsonb",
        [
            (ms, t, code, ms)
            for code, k in reg["skills"].items()
            for ms in [
                json.dumps(
                    {
                        m["b"]: {
                            "descriptor": m["d"],
                            "scale": m.get("s", "none"),
                            "source": m.get("src", ""),
                        }
                        for m in k.get("ms", [])
                    }
                )
            ]
        ],
    )

    many(
        "insert into learning_objective (tenant_id, code, band, subject, unit, title, signal,"
        " confidence, source) values (%s,%s,%s,%s,%s,%s,%s,%s,'school')"
        " on conflict (tenant_id, code) do update set band=excluded.band,"
        " subject=excluded.subject, unit=excluded.unit, title=excluded.title,"
        " signal=excluded.signal, confidence=excluded.confidence, updated_at=now()",
        [
            (
                t,
                lo["code"],
                lo["band"],
                lo["subject"],
                lo["unit"],
                lo["title"],
                lo["signal"],
                lo["confidence"],
            )
            for lo in reg["learning_objectives"]
        ],
    )

    many(
        "insert into learning_objective_skill (tenant_id, lo_code, skill_code, source)"
        " values (%s,%s,%s,'school') on conflict do nothing",
        [(t, row["lo"], row["skill"]) for row in reg["learning_objective_skills"]],
    )

    many(
        "insert into activity (tenant_id, code, band, strand, name, objective, level_1,"
        " level_2, level_3, confidence, requirement, printable, note, source_file, source_tab,"
        " source_row, source_url) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"
        # the seed starts an activity; after that the K2 upload and the people who edit own its words, so a load
        # never writes them back (M0-02: a load that did would undo the upload and every edit on the next deploy)
        " on conflict (tenant_id, code) do nothing",
        [
            (
                t,
                a["code"],
                a["band"],
                a["strand"],
                a["name"],
                a["objective"],
                a["level_1"],
                a["level_2"],
                a["level_3"],
                a["confidence"],
                a["requirement"],
                a["printable"],
                a["note"],
                a["source_file"],
                a["source_tab"],
                a["source_row"],
                a["source_url"],
            )
            for a in reg["activities"]
        ],
    )

    many(
        "insert into activity_skill (tenant_id, activity_code, skill_code, source)"
        " values (%s,%s,%s,'school') on conflict do nothing",
        [(t, row["activity"], row["skill"]) for row in reg["activity_skills"]],
    )

    many(
        "insert into report_item (tenant_id, skill_code, band, title, section)"
        " values (%s,%s,%s,%s,%s)"
        " on conflict (tenant_id, skill_code, band, title) do update set"
        " section=excluded.section, updated_at=now()",
        [(t, r["skill"], r["band"], r["title"], r["section"]) for r in reg["report_items"]],
    )


def _levels(conn: db.Conn, t: db.Id) -> None:
    for lv in settings.seed("levels.json", "levels"):
        conn.execute(
            "insert into level_rule (tenant_id, band, level, rung_codes,"
            " foundational_rung_code, probe_rung_code) values (%s,%s,%s,%s,%s,%s)"
            " on conflict (tenant_id, band, level) do update set rung_codes=excluded.rung_codes,"
            " foundational_rung_code=excluded.foundational_rung_code,"
            " probe_rung_code=excluded.probe_rung_code, updated_at=now()",
            (
                t,
                lv["band"],
                lv["level"],
                lv["rung_codes"],
                lv["foundational_rung_code"],
                lv["probe_rung_code"],
            ),
        )


def _misconceptions(conn: db.Conn, t: db.Id, only: set[str] | None = None) -> None:
    for m in settings.seed("misconceptions.json", "misconceptions"):
        if only is not None and m["code"] not in only:
            continue
        conn.execute(
            "insert into misconception (tenant_id, code, op, name, description, repair_hint,"
            " detectable_by, source, external_ref, skill_from, skill_code)"
            " values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"
            " on conflict (tenant_id, code, op) do update set name=excluded.name,"
            " description=excluded.description, repair_hint=excluded.repair_hint,"
            " detectable_by=excluded.detectable_by, source=excluded.source,"
            " external_ref=excluded.external_ref, skill_from=excluded.skill_from,"
            " skill_code=excluded.skill_code, updated_at=now()",
            (
                t,
                m["code"],
                m["op"],
                m["name"],
                m.get("description", ""),
                m["repair_hint"],
                m["detectable_by"],
                m.get("source", ""),
                m.get("external_ref"),
                m.get("skill_from", "operation"),
                m.get("skill_code"),
            ),
        )


def _dimensions(conn: db.Conn, t: db.Id) -> None:
    rows = settings.seed("case_dimensions.json", "case_dimensions")
    for i, d in enumerate(rows, start=1):
        conn.execute(
            "insert into case_dimension (tenant_id, code, name, description, allowed_values,"
            " dimension_order, source) values (%s,%s,%s,%s,%s,%s,%s)"
            " on conflict (tenant_id, code) do update set name=excluded.name,"
            " description=excluded.description, allowed_values=excluded.allowed_values,"
            " dimension_order=excluded.dimension_order, source=excluded.source, updated_at=now()",
            (t, d["name"], d["name"], d.get("why", ""), _text_array(d["allowed"]), i, d.get("source", "")),
        )
    # the seed is the whole vocabulary every case is written in: a dimension it no longer names goes
    names = [d["name"] for d in rows]
    conn.execute("delete from case_dimension where tenant_id = %s and code <> all(%s)", (t, names))


def _taxonomy_cases(conn: db.Conn, t: db.Id) -> None:
    for c in settings.seed("taxonomy_cases.json", "taxonomy_cases"):
        words = (c["section"], c["section_name"], c["label"], c.get("example_text", ""))
        held = (json.dumps(c["example"]), json.dumps(c["match"]), c.get("min_items", 12))
        conn.execute(
            "insert into taxonomy_case (tenant_id, code, taxonomy, section, section_name, label, example_text,"
            " example, match, min_items) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"
            " on conflict (tenant_id, code) do update set taxonomy=excluded.taxonomy, section=excluded.section,"
            " section_name=excluded.section_name, label=excluded.label, example_text=excluded.example_text,"
            " example=excluded.example, match=excluded.match, min_items=excluded.min_items, updated_at=now()",
            (t, c["code"], c["taxonomy"], *words, *held),
        )


def _skill_sets(conn: db.Conn, t: db.Id, only: set[str] | None = None) -> None:
    """Insert only. The seed is the first draft of a set; after that the row belongs to Neha and
    Achal, who edit it in the app. An upsert here would silently overwrite their words and rules
    on the next `engine load` — and they would have no way to know. A level the seed teaches in another grade than
    the skill's own (`level_band`) is first drafted there too; a database loaded before is moved by a migration.
    What its rung said (`rungs.json`: its grade, place on the ladder, description and registry skills) is the seed's,
    as the rung's row was, and is set on every load (B4, goals/b4-the-rung-folded-in.yaml)."""
    rungs = {r["code"]: r for r in settings.seed("rungs.json", "rungs")}
    for s in settings.seed("skill_sets.json", "skill_sets"):
        if only is not None and s["code"] not in only:
            continue
        own = [s[k] for k in ("code", "rung_code", "name", "learning_objective", "philosophy", "formats")]
        r = rungs[s["rung_code"]]
        rung = (r["band"], r["ladder_order"], r["descriptor"], r["skill_codes"])
        conn.execute(
            "insert into skill (tenant_id, code, rung_code, name, learning_objective,"
            " philosophy, formats, misconception_codes, difficulty, eval_type, level_band,"
            " grade, ladder_order, descriptor, registry_codes)"
            " values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"
            " on conflict (tenant_id, code) do nothing",
            (
                t,
                *own,
                s["misconception_codes"],
                json.dumps(s["difficulty"]),
                s.get("eval_type", "computable"),
                json.dumps(s.get("level_band", {})),
                *rung,
            ),
        )
        conn.execute(
            "update skill set grade = %s, ladder_order = %s, descriptor = %s, registry_codes = %s"
            " where tenant_id = %s and rung_code = %s"
            " and row(grade, ladder_order, descriptor, registry_codes) is distinct from row(%s, %s, %s, %s::text[])",
            (*rung, t, s["rung_code"], *rung),
        )


def load_some(conn: db.Conn, t: db.Id, skills: set[str], mistakes: set[str]) -> None:
    """Only these sets and mistakes from the seed, as `load_all` writes them: for work that must reach live, where only
    `engine load --settings` runs (`engine curriculum shapes-live`)."""
    _misconceptions(conn, t, mistakes)
    _skill_sets(conn, t, skills)


def load_all() -> dict[str, int]:
    with db.connect() as conn:
        t = _tenant(conn)
        vocabulary.load(conn, t, settings.seed)
        register.load(conn, t, settings.seed)
        for step in (
            _registry,
            _levels,
            _misconceptions,
            _dimensions,
            _taxonomy_cases,
            settings.load,
            _skill_sets,
            subject_map.load_subjects,
            english.subject,
            # the subject sheets (#1394), once their subjects are rows: English's too, or a first load skips its sheets
            # ("no subject") and the next load adds them (test_loaders left 2 prompt_sheet rows, 10 Dec)
            prompt_sheet.load,
            english.mistakes,
        ):
            step(conn, t)
        question_formats.load_types(conn, t, settings.seed)
        english.kinds(conn, t)
        english.skills(conn, t)
        topics.load(conn, t, english.with_english(settings.seed))
        english.level_kinds(conn, t)
        english.samples(conn, t)
        question_formats.load(conn, t, settings.seed)
        asks.load(conn, t, settings.seed)
        topics.prerequisites(conn, t, settings.seed)
        english.prerequisites(conn, t)
        subject_map.apply(
            conn, t
        )  # CP-54 A1: every in-scope objective and activity reaches the one subject list
        # CP-54: the frameworks an objective is held against, from the crosswalk and the spine
        frameworks.load(conn, t)
        # a school's first load is its curriculum's version 1, once it has skills (C3); later loads leave versions alone
        conn.execute("select curriculum_begins(%s)", (t,))
        # ADR 0211: the Studio's chain, and builds of what `curriculum.scope` holds (config is here only now)
        conn.execute("select curriculum_studio_begins(%s)", (t,))
        conn.commit()
        return db.counts(conn, FILLED_TABLES + english.SAMPLE_TABLES)


def load_settings() -> dict[str, int]:
    """Prompts, settings (numbers and the rest, all `config`), the English samples and the curriculum frameworks (rows that approve nothing), upserted as `load_all` does:
    every deploy runs it (`engine load --settings`), so they are live with the code that reads them."""
    with db.connect() as conn:
        t = _tenant(conn)
        settings.load(conn, t)
        subject_map.load_subjects(conn, t)
        prompt_sheet.load(conn, t)  # #1394: never fails the load; a sheet it cannot place is skipped and said
        subject_map.apply(conn, t)
        english.samples(conn, t)
        # CP-54: like the samples, rows that approve nothing; a link a person made is kept
        frameworks.load(conn, t)
        conn.execute("select curriculum_studio_begins(%s)", (t,))  # ADR 0211, as load_all
        conn.commit()
        return db.counts(conn, ("prompt", "config", *english.SAMPLE_TABLES, *FRAMEWORK_TABLES))
