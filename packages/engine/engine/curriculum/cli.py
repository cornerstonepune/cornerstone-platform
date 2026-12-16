"""`engine curriculum goal`: the slice `curriculum-maths` sentences, checked; `engine curriculum link-questions`: each kind
of question in scope gets one objective (ADR 0195)."""

import typer

from engine.core import db, prompt_sheet
from engine.curriculum import goal, lessons, link_questions, retag, shapes_live, units, web, web_check
from engine.w1_bank import curriculum_signoff
from engine.w1_bank.cli_map import staff_of
from engine.w1_bank.curriculum_confirm import Refused


def _draft_sheet(subject: str) -> int | None:
    """The sheet version lesson drafts ask with: the subject's newest seeded lesson sheet, so a checker fix seeded as a
    new sheet version reaches the drafts before a score makes it the live one (ADR 0202). None: no lesson sheet."""
    got = [
        s["version"]
        for s in prompt_sheet.seeded()
        if s["purpose"] == "skill.lesson" and s["subject"] == subject
    ]
    return max(got, default=None)


def register(app: typer.Typer) -> None:
    """Adds `goal` and `link-questions` to the `engine curriculum` commands."""
    _register_lessons_sign(app)

    units.register(app)
    retag.register(app)
    shapes_live.register(app)
    web.register(app)
    web_check.register(app)
    register_signing(app)

    @app.command("goal")
    def goal_(
        name: str = typer.Argument(..., help=f"One of: {', '.join(goal.NAMES)}"),
        live: bool = typer.Option(False, "--live", help=f"Read the live database ({goal.LIVE_ENV})"),
        url: str | None = typer.Option(None, "--db", help="Read this database instead of DATABASE_URL"),
    ) -> None:
        """One sentence of slice curriculum-maths, checked: prints PASS or FAIL with counts; exit 1 on FAIL."""
        if name not in goal.CHECKS:
            typer.echo(f"unknown goal {name}: one of {', '.join(goal.NAMES)}", err=True)
            raise typer.Exit(2)
        with db.connect(goal.url(live, url)) as conn:
            ok, line = goal.run(conn, name)
        typer.echo(line)
        if not ok:
            raise typer.Exit(1)

    @app.command("link-questions")
    def link_questions_(
        grade: str = typer.Option(..., "--grade", help="One of config curriculum.scope's grades"),
        estimate_only: bool = typer.Option(False, "--estimate", help="Count and price the calls; no call"),
        max_rupees: float | None = typer.Option(
            None,
            "--max-rupees",
            help=f"Stop before a kind could pass this (default: threshold {link_questions.MAX_RUPEES_KEY})",
        ),
        stage: str = typer.Option("draft", "--stage", help="The cp-54 campaign's stage that pays"),
    ) -> None:
        """Every kind of question of one grade gets one objective, checked by a separate checker, or the gap list.
        Always priced first; never makes a link signed or live (gate G1 does)."""
        from engine.skills import machines

        with db.connect() as conn:
            t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            try:
                e = link_questions.estimate(conn, t, grade)
            except link_questions.NotInScope as x:
                typer.echo(str(x), err=True)
                raise typer.Exit(2) from x
            typer.echo(
                f"{grade}: {e.kinds} kinds to link ({e.skipped} already done): {e.by_code} by code, {e.to_choose} to"
                f" choose, {e.gaps} for the gap list; about {e.calls} calls, ₹{e.rupees:.0f} (worst ₹{e.worst_rupees:.0f})"
            )
            if estimate_only:
                return
            # the scope's subject: its live sheet is the prompt's (#1395; maths' sheet v1 is the shared row's bytes)
            ask = machines.model_ask(conn, None, stage, link_questions.subject_of(conn, t, grade))
            r = link_questions.link(conn, t, grade, ask, max_rupees)
            conn.commit()
        typer.echo(
            f"  {r.checked} checked, {r.sent_back} sent back, {r.gaps} on the gap list, {r.left} left;"
            f" {r.calls} calls, ₹{r.rupees:.0f}" + (f"; stopped: {r.stopped}" if r.stopped else "")
        )
        for f in r.faults:
            typer.echo(f"  {f}")

    @app.command("lessons")
    def lessons_(
        grade: str = typer.Option(..., "--grade", help="One of config curriculum.scope's grades"),
        lo: str | None = typer.Option(None, "--lo", help="Only this objective"),
        limit: int | None = typer.Option(None, "--limit", help="Make at most this many lessons"),
        estimate_only: bool = typer.Option(False, "--estimate", help="Count and price the calls; no call"),
        max_rupees: float | None = typer.Option(
            None,
            "--max-rupees",
            help=f"Stop before a lesson could pass this (default: threshold {lessons.MAX_RUPEES_KEY})",
        ),
        stage: str = typer.Option("draft", "--stage", help="The cp-54 campaign's stage that pays"),
    ) -> None:
        """A lesson for each objective of one grade that has a unit and none yet, checked by a separate checker, or the
        gap list. Always priced first; never makes a lesson signed or live (gates G2 and the countersign do)."""
        run_lessons(grade, lo, limit, estimate_only, max_rupees, stage)


def run_lessons(grade: str, lo: str | None, limit: int | None, estimate_only: bool, max_rupees: float | None,
                stage: str) -> None:  # fmt: skip
    """`engine curriculum lessons`: price, then make, then say what happened."""
    from engine.skills import machines

    with db.connect() as conn:
        t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        try:
            e = lessons.estimate(conn, t, grade, lo=lo, limit=limit)
        except lessons.NotInScope as x:
            typer.echo(str(x), err=True)
            raise typer.Exit(2) from x
        typer.echo(
            f"{grade}: {e.lessons} lessons to make ({e.waiting} objectives wait for a unit); about {e.calls} calls,"
            f" ₹{e.rupees:.0f} (worst ₹{e.worst_rupees:.0f})"
        )
        if estimate_only:
            return
        sk, subject = lessons.skill(), link_questions.subject_of(conn, t, grade)
        # ADR 0202: drafts ask with the unscored prompt and the subject's newest seeded lesson sheet
        drafts = lessons.drafting(conn, sk, t)
        version, sheet = (sk["version"], _draft_sheet(subject)) if drafts else (None, None)
        r = lessons.make(
            conn,
            t,
            grade,
            machines.model_ask(conn, version, stage, subject, sheet),
            max_rupees,
            sk,
            lo=lo,
            limit=limit,
            done=conn.commit,
        )
        conn.commit()
    typer.echo(
        f"  {r.checked} {'drafts (unscored prompt, unsigned)' if version else 'checked'}, {r.refused} refused, {r.left} left; {r.calls} calls, ₹{r.rupees:.0f}"
        + (f"; stopped: {r.stopped}" if r.stopped else "")
    )
    for f in r.faults:
        typer.echo(f"  {f}")


def run_sign_off(grade: str, by: str, drop_odd: bool) -> None:
    """`engine curriculum sign-off`: drop the odd links if asked, sign, say the counts; refused writes nothing."""
    with db.connect() as conn:
        who = staff_of(conn, by)
        try:
            dropped = curriculum_signoff.drop_odd(conn, who, by, grade) if drop_odd else 0
            r = curriculum_signoff.sign(conn, who, by, grade)
            subject = curriculum_signoff._scope(conn, grade, curriculum_signoff._tenant(conn, who))
            row = conn.execute(
                "select id from approval where kind = 'curriculum_link' and target like %s and detail ? 'statements'"
                " and tenant_id = (select tenant_id from staff where id = %s) order by created_at desc limit 1",
                (f"{grade}~{subject}~%", who),
            ).fetchone()
        except Refused as no:
            conn.rollback()
            typer.echo(f"{no}\nNothing was written.")
            raise typer.Exit(1) from no
        conn.commit()
    typer.echo(
        f"{grade}: {r['links']} links confirmed, {dropped} odd links dropped, {r['tags']} question tags made live,"
        f" approval {row['id'] if row else 'none'}"
    )


def run_lessons_sign(grade: str, by: str, read_drafts: bool = False) -> None:
    """`engine curriculum lessons-sign`: sign under the exception, say the count; refused writes nothing."""
    with db.connect() as conn:
        who = staff_of(conn, by)
        t = db.one(conn, "select tenant_id from staff where id = %s", (who,))["tenant_id"]
        try:
            n = lessons.sign_pre_educator(conn, t, grade, who, read_drafts=read_drafts)
        except (lessons.NotAllowed, lessons.NotInScope) as no:
            conn.rollback()
            typer.echo(f"{no}\nNothing was written.")
            raise typer.Exit(1) from no
        conn.commit()
    typer.echo(f"{grade}: {n} lessons made live by the signer alone, each marked pre-educator")


def _register_lessons_sign(app: typer.Typer) -> None:
    """Adds `lessons-sign` (ADR 0195 amendment, 9 Dec 2026)."""

    @app.command("lessons-sign")
    def lessons_sign_(
        grade: str = typer.Option(..., "--grade", help="One of config curriculum.scope's grades"),
        by: str = typer.Option(..., "--by", help="The email of the subject's named signer"),
        read_drafts: bool = typer.Option(
            False,
            "--read-drafts",
            help="The signer read the grade's unsigned drafts whole and passed them (ADR 0202)",
        ),
    ) -> None:
        """While config curriculum.lesson.single_signer_until_educators is on, the named signer alone makes the grade's
        checked lessons live, each marked pre-educator (ADR 0195 amendment, 9 Dec 2026). Refused, writing nothing, otherwise."""
        run_lessons_sign(grade, by, read_drafts)

    @app.command("lessons-sample")
    def lessons_sample_(
        grade: str = typer.Option(..., "--grade", help="One of config curriculum.scope's grades"),
        n: int = typer.Option(30, "--n", help="How many lessons"),
    ) -> None:
        """Read-only, free: n of the grade's checked lessons, picked blind (by a hash of the code), as Markdown (B1)."""
        with db.connect() as conn:
            t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            typer.echo(lessons.sample(conn, t, grade, n))


def run_signer(by: str) -> None:
    """`engine curriculum signer`: name the person, or say why not; refused writes nothing."""
    with db.connect() as conn:
        try:
            subject = curriculum_signoff.name_signer(conn, staff_of(conn, by), by)
        except Refused as no:
            conn.rollback()
            typer.echo(f"{no}\nNothing was written.")
            raise typer.Exit(1) from no
        conn.commit()
    typer.echo(f"The signer of subject {subject} is named.")


def register_signing(app: typer.Typer) -> None:
    """The signer's two commands: name the signer (#1375), and sign one grade (#1360)."""

    @app.command("sign-off")
    def sign_off_(
        grade: str = typer.Option(..., "--grade", help="The grade to sign, e.g. G1"),
        by: str = typer.Option(..., "--by", help="The email of the maths signer"),
        drop_odd: bool = typer.Option(
            False, "--drop-odd", help="First delete the grade's odd links of the extends kind"
        ),
    ) -> None:
        """What the sign-off page's Sign does, as the named signer (#1360). Refused, writing nothing, for anyone else.
        Prints counts only."""
        run_sign_off(grade, by, drop_odd)

    @app.command("signer")
    def signer_(by: str = typer.Option(..., "--by", help="The email of the person to name")) -> None:
        """Names the person the maths signer when no one is (#1375). Refused, writing nothing, when someone else is."""
        run_signer(by)
