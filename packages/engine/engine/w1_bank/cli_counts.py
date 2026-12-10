"""`engine curriculum counts` (CP-54): what is live, read from the database, for the people who ask "how much is in?".
Read-only: it writes nothing and calls no model. One plain line per figure, so a run's log is the answer.

Objectives per band in scope (live, reworded, retired, new, without a subject), activities per grade (with no objective yet, which
is what `needs_link` means), the profile's capability links, each apply-seed run, and the model spend per skill purpose
(calls, rupees, first and last call) so it can be set beside the API console."""

import typer

from engine.core import db, settings
from engine.w1_bank import chain_draft
from engine.w1_bank.k2_upload import curriculum_app


def gather(conn: db.Conn, t: db.Id) -> dict[str, list[dict]]:
    """The figures, as rows by section."""

    bands = (settings.config(conn, "curriculum.subjects") or {}).get(
        "bands", []
    )  # the grades in scope: a row

    def rows(sql: str, *args: object) -> list[dict]:
        return [dict(r) for r in conn.execute(sql, args).fetchall()]  # type: ignore[arg-type]

    def by_grade(found: list[dict]) -> list[dict]:  # the school's own order of grades, never the text order
        return sorted(found, key=lambda r: bands.index(r["band"]))

    return {
        "objectives": by_grade(
            rows(
                "select band, count(*) filter (where not retired) as live,"
                " count(*) filter (where not retired and source_text is not null and source_text <> title) as reworded,"
                " count(*) filter (where retired) as retired,"
                " count(*) filter (where code ~ '^LO-[A-Z0-9]+-N') as new,"
                " count(*) filter (where not retired and subject_code is null) as no_subject"
                " from learning_objective where tenant_id = %s and band = any(%s) group by band",
                t,
                bands,
            )
        ),
        "activities": by_grade(
            rows(
                "select a.band, count(*) as activities,"
                " count(*) filter (where not exists (select 1 from activity_objective x where x.tenant_id = a.tenant_id"
                " and x.activity_code = a.code)) as needs_link, count(*) filter (where a.subject_code is null) as no_subject"
                " from activity a where a.tenant_id = %s and a.band = any(%s) group by a.band",
                t,
                bands,
            )
        ),
        "capability_links": rows(
            "select count(*) as links, count(distinct o.lo_code) as objectives from objective_statement o"
            " join framework_statement g on g.tenant_id = o.tenant_id and g.framework_code = o.framework_code"
            " and g.code = o.statement_code and g.kind = 'group' where o.tenant_id = %s and o.framework_code = %s",
            t,
            chain_draft.PROFILE_CODE,
        ),
        "apply_seed_runs": rows(
            "select id::text as run, started_at::text as at, status, request->>'part' as part,"
            " request->'counts' as counts from flow_run where tenant_id = %s and flow = 'curriculum.apply-seed'"
            " order by started_at",
            t,
        ),
        # Nimish, 9 Dec: every marked answer and child linked through question -> objective (ADR 0197 item 3): confirmed
        # answers, those whose question kind has a live link, and the children with at least one, by the child's grade now
        "answers_to_objectives": by_grade(
            rows(
                "select c.band, count(distinct o.item_result_id) as answers,"
                " count(distinct o.item_result_id) filter (where o.lo_code is not null) as linked,"
                " count(distinct o.child_id) as children,"
                " count(distinct o.child_id) filter (where o.lo_code is not null) as children_linked,"
                " count(distinct o.lo_code) as objectives_reached,"
                # Nimish, 10 Dec: every answer keeps its level (Easy..Advance)? on the question, or on its paper
                " count(distinct o.item_result_id) filter (where i.source = 'legacy') as old_papers,"
                " count(distinct o.item_result_id) filter (where i.difficulty is not null) as level_on_question,"
                " count(distinct o.item_result_id) filter (where st.difficulty is not null) as level_on_paper,"
                " count(distinct o.item_result_id) filter (where i.difficulty is null and st.difficulty is null"
                " and st.level is not null) as paper_level_word_only,"
                " count(distinct o.item_result_id) filter (where coalesce(i.difficulty, st.difficulty) is null) as no_level"
                " from evidence_objective o join child_now c on c.id = o.child_id"
                " join item_result r on r.id = o.item_result_id join item i on i.id = r.item_id"
                " left join capture cp on cp.id = r.capture_id left join sheet_instance si on si.id = cp.sheet_instance_id"
                " left join sheet_template st on st.id = si.sheet_template_id"
                " where o.tenant_id = %s and c.band = any(%s) group by c.band",
                t,
                bands,
            )
        ),
        # 9 Dec night: the confirmed answers with no objective yet, by what their question is, so the gap has a cause
        "unlinked_answers": rows(
            "select i.status as item_status, coalesce(s.grade, '-') as skill_grade, coalesce(tp.subject_code, '-') as subject,"
            " coalesce(i.skill_set_code, '-') as skill_set, coalesce(i.template, '-') as template,"
            " coalesce((select q.status from question_objective q where q.tenant_id = i.tenant_id"
            " and q.skill_set_code = i.skill_set_code and q.template = i.template and q.status <> 'retired'"
            " order by q.status = 'live' desc limit 1), '-') as link, count(distinct o.item_result_id) as answers"
            " from evidence_objective o join item_result r on r.id = o.item_result_id join item i on i.id = r.item_id"
            " left join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code"
            " left join topic tp on tp.tenant_id = s.tenant_id and tp.code = s.topic_code"
            " where o.tenant_id = %s and o.lo_code is null group by 1, 2, 3, 4, 5, 6 order by answers desc, 4, 5 limit 40",
            t,
        ),
        # the objectives the last `stmt-gaps` run made, as each now stands (codes and flags only, never a title)
        "gap_objectives": rows(
            "select os.statement_code as statement, lo.code, lo.band, coalesce(lo.subject_code, '-') as subject,"
            " lo.retired, lo.source, lo.title like 'The child%%' as worded, coalesce(lo.unit_code, '-') as unit,"
            " os.source as link from objective_statement os join learning_objective lo on lo.tenant_id = os.tenant_id"
            " and lo.code = os.lo_code where os.tenant_id = %s and os.proposal_id = (select id from flow_run where"
            " tenant_id = %s and flow = 'curriculum.stmt-gaps' order by started_at desc limit 1) order by lo.code",
            t,
            t,
        ),
        # one note per child per assessment (ADR 0182): written, and signed by an educator (ADR 0196)
        "assessment_notes": rows(
            "select count(distinct (child_id, assessment_key)) as notes,"
            " count(distinct (child_id, assessment_key)) filter (where approved_at is not null) as signed,"
            " count(distinct assessment_key) as assessments"
            " from parent_note where tenant_id = %s and assessment_key is not null",
            t,
        ),
        "spend": rows(
            "select flow, count(*) as calls, round(sum(cost_inr)::numeric, 2) as cost_inr, min(started_at)::text as first,"
            " max(started_at)::text as last from flow_run where tenant_id = %s and flow like 'skill.%%' group by flow"
            " order by flow",
            t,
        ),
    }


@curriculum_app.command("counts")
def counts() -> None:
    """What is live: objectives and activities per band, capability links, answers and children reaching an objective,
    assessment notes, apply-seed runs, skill spend. Read-only."""
    with db.connect() as conn:
        t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        got = gather(conn, t)
    for section, rows in got.items():
        typer.echo(f"-- {section}")
        for r in rows:
            typer.echo("  " + "  ".join(f"{k}={v}" for k, v in r.items()))
