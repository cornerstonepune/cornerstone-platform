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
    relay_chat(), conn.commit)` → prints exactly `relay: <posted> posted, <waiting> waiting for a chat` and nothing
    else (no name, no phone, no words). Lives here, a door, because engine/desk may not import an adapter."""
    with db.connect(url) as conn:
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        posted, still = desk_relay.relay(conn, tenant, relay_chat(), conn.commit)
    typer.echo(f"relay: {posted} posted, {still} waiting for a chat")
