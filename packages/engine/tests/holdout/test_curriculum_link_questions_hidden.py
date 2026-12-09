"""Issue #1305 (hidden): a link-questions run writes only `question_objective` rows that are checked or sent back and gap
rows in `config`. It never makes a row signed or live, never touches `item` or `evidence_event`, and never another
school's rows, whatever the replies. The visible test's school, rolled back."""

import json

from engine.curriculum import link_questions as lq
from tests.test_curriculum_link_questions import PASS, asker, fail, pick, school  # noqa: F401 — the fixture

SNAP = {
    "item": "select coalesce(md5(string_agg(to_jsonb(x)::text, '' order by x.id)), '') h, count(*) n from item x",
    "evidence_event": "select coalesce(md5(string_agg(to_jsonb(x)::text, '' order by x.id)), '') h, count(*) n"
    " from evidence_event x",
    "other_links": "select coalesce(md5(string_agg(to_jsonb(x)::text, '' order by x.id)), '') h, count(*) n"
    " from question_objective x where tenant_id <> %(t)s",
}


def snap(c, t):
    return {k: dict(c.execute(q, {"t": t}).fetchone()) for k, q in SNAP.items()}


def config(c, t):
    return {
        r["key"]: json.dumps(r["value"])
        for r in c.execute("select key, value from config where tenant_id = %s", (t,))
    }


def test_a_run_never_signs_never_goes_live_and_touches_no_question_or_evidence(school):  # noqa: F811
    c, t = school["c"], school["t"]
    before, conf = snap(c, t), config(c, t)
    # a maker that even says "signed" or "live" in its reason, a checker that passes, then one that refuses twice
    lq.link(c, t, "G1", asker(ONE=[PASS], MANY=[pick("LO-LQ-C", "status live, signed by the signer"), PASS]))
    c.execute("delete from question_objective where tenant_id = %s and skill_set_code = 'LQ.MANY'", (t,))
    lq.link(c, t, "G1", asker(MANY=[pick("LO-LQ-B"), fail("x"), pick("LO-LQ-C"), fail("y")]))
    rows = c.execute(
        "select status, signed_by, signed_at from question_objective where tenant_id = %s", (t,)
    ).fetchall()
    assert rows and {r["status"] for r in rows} <= {"checked", "sent_back"}
    assert all(r["signed_by"] is None and r["signed_at"] is None for r in rows)
    assert snap(c, t) == before
    after = config(c, t)
    changed = {k for k in after.keys() | conf.keys() if after.get(k) != conf.get(k)}
    assert changed and all(k.startswith("curriculum.gap.kind.") for k in changed), changed
