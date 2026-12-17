"""The School-OS wings' command lines (ADR 0142 rule 6): `engine family …`, `engine fees …` and `engine desk …`, each
the wing's own. Registered here, apart from engine/cli.py, which is at its ceiling. `engine desk relay` is here too:
it builds the Chatwoot adapter, which the desk wing may not import."""

import typer

from engine.core import db  # noqa: F401  (the command body opens the database)
from engine.desk import relay as desk_relay  # noqa: F401  (the command body runs it)
from engine.desk.cli import desk_app
from engine.family.cli import family_app
from engine.fees.cli import fees_app


def register(app: typer.Typer) -> None:
    app.add_typer(family_app, name="family")
    app.add_typer(fees_app, name="fees")
    app.add_typer(desk_app, name="desk")


def relay_chat():
    """The school's Chatwoot from the environment (engine/adapters/chatwoot.py, #1075). Tests replace this."""
    from engine.adapters.chatwoot import Chatwoot

    return Chatwoot.from_env()


@desk_app.command("relay")
def relay_(
    url: str | None = typer.Option(None, "--db", help="Use this database instead of DATABASE_URL"),
) -> None:
    """Posts each request sent from a parent's page into the parent's Chatwoot chat, as a private note (ADR 0147).

    Opens `db.connect(url)`; the school is the one `db.tenant_slug()` names; `desk_relay.relay(conn, tenant,
    relay_chat(), conn.commit, <counts each call>)` → prints exactly `relay: <posted> posted, <waiting> waiting for a
    chat`; then, when any request failed, a second line `relay: <failed> could not be posted` and exit code 1 (ADR 0164
    item 10). When the relay raises `ChatwootError` (engine/adapters/chatwoot.py; Chatwoot down or refusing the token)
    → prints only `relay stopped: <the error's own words>` (they never carry a phone, a token or words) and exit code
    1; any other exception goes up as it is. Nothing printed names anyone. Lives here, a door, because engine/desk may
    not import an adapter."""
    from engine.adapters.chatwoot import ChatwootError

    failures = 0

    def count_failure() -> None:
        nonlocal failures
        failures += 1

    try:
        with db.connect(url) as conn:
            tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            posted, still = desk_relay.relay(conn, tenant, relay_chat(), conn.commit, count_failure)
    except ChatwootError as e:
        typer.echo(f"relay stopped: {e}")
        raise typer.Exit(1)
    typer.echo(f"relay: {posted} posted, {still} waiting for a chat")
    if failures:
        typer.echo(f"relay: {failures} could not be posted")
        raise typer.Exit(1)


@desk_app.command("tick")
def tick_(
    url: str | None = typer.Option(None, "--db", help="Use this database instead of DATABASE_URL"),
) -> None:
    """Runs the parent tickets' escalation tick once (ADR 0233 item 7), as the engine's own ticker does every minute:
    prices the open tickets with no deadline, records and emails the late ones' next step, closes the quiet low ones.

    Opens `db.connect(url)`; the school is the one `db.tenant_slug()` names; `escalate.tick(conn, tenant, now,
    Mail.from_env(), escalate.site_url(os.environ))` (the ticker's `tick_once`) → prints exactly `tick: <priced> priced, <escalated> escalated,
    <emails> emails, <closed> closed`, then `tick: email is off` when no mail is set up. Takes the ticker's lock, so it
    never runs beside it: when the lock is held it prints `tick: another tick is running` and exits 0. Nothing printed
    names anyone."""
    from engine.adapters.mail import Mail
    from engine.api import ticker as desk_route

    mail = Mail.from_env()
    done = desk_route.tick_once(mail=mail, url=url)
    if done is None:
        typer.echo("tick: another tick is running")
        return
    typer.echo(
        f"tick: {done['priced']} priced, {done['escalated']} escalated, {done['emails']} emails, {done['closed']} closed"
    )
    if not mail.configured:
        typer.echo("tick: email is off")


def alerts_mail(mailbox: str | None = None):
    """payments@ (engine/adapters/gmail.py, ADR 0231 item 1): from the token in the environment, else from the school's
    service account acting as `mailbox`; None when neither is set. Tests replace this."""
    from engine.adapters.gmail import from_env

    return from_env(mailbox=mailbox)


@fees_app.command("email-receipts")
def email_receipts_() -> None:
    """Send the receipt emails the office queued (ADR 0252), up to a batch a run, as the parents' sender
    (PARENT_MAIL_FROM). Counts only. Sends nothing while config fees.receipt_email is off. Here, not in fees/cli.py: it
    builds the mail adapter, which the fee wing may not import."""
    import os

    from engine.adapters.mail import Mail
    from engine.fees import receipts

    with db.connect() as conn:
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        mail = Mail.from_env(sender_env="PARENT_MAIL_FROM")
        total = {"sent": 0, "failed": 0}
        while True:  # batches until the queue is empty or a batch sends nothing (switch off, cap reached)
            done = receipts.tick(conn, tenant, mail, os.getenv("PARENT_MAIL_REPLY_TO") or None)
            conn.commit()
            for k in total:
                total[k] += done[k]
            if done["sent"] + done["failed"] == 0:
                break
        for k, v in total.items():
            typer.echo(f"  {k}: {v}")


@fees_app.command("read-alerts")
def read_alerts_() -> None:
    """Read the bank's credit alert e-mails from payments@ into the tally (ADR 0231). Counts only. Does nothing, and
    says why, while config fees.alerts is off or the mailbox has neither a token nor the service account and
    `mailbox` (config fees.alerts.mailbox). Here, not in fees/cli.py: it builds the
    Gmail adapter, which the fee wing may not import."""
    from engine.core import settings
    from engine.fees import alerts

    with db.connect() as conn:
        cfg = settings.config(conn, "fees.alerts")
        mailbox = cfg.get("mailbox") if isinstance(cfg, dict) else None
        for k, v in alerts.run(conn, alerts_mail(mailbox)).items():
            typer.echo(f"  {k}: {v}")
