"""#1375 (`engine curriculum signer`, `w1_bank/curriculum_signoff.name_signer`): the dispatcher of the run is named the school's
signer for its curriculum subject (config `curriculum.signer.<subject>`), once. Someone else already named is never replaced.
The #1360 test school, rolled back."""

from contextlib import contextmanager

from typer.testing import CliRunner

from engine.cli import app as cli_app
from engine.core import db, settings
from tests.test_curriculum_signoff import _Same, world  # noqa: F401 (the fixture)


def _run(c, monkeypatch, by):
    @contextmanager
    def fake(*_a, **_k):
        yield _Same(c)

    monkeypatch.setattr(db, "connect", fake)
    return CliRunner().invoke(cli_app, ["curriculum", "signer", "--by", by])


def _named(c, w):
    return settings.config(c, f"curriculum.signer.{w['subj']}", tenant=w["t"])


def _approvals(c, w):
    return c.execute(
        "select count(*) as n from approval where tenant_id = %s and target like %s",
        (w["t"], f"signer~{w['subj']}~%"),
    ).fetchone()["n"]


def test_with_no_one_named_the_dispatcher_becomes_the_signer_and_it_is_logged(world, monkeypatch):  # noqa: F811
    c, w = world
    c.execute(
        "delete from config where tenant_id = %s and key = %s", (w["t"], f"curriculum.signer.{w['subj']}")
    )
    r = _run(c, monkeypatch, w["semail"])
    assert r.exit_code == 0, r.output
    assert str(_named(c, w)) == str(w["signer"])
    assert _approvals(c, w) == 1
    assert w["semail"] not in r.output  # counts and words only, never the email


def test_the_named_signer_again_changes_nothing(world, monkeypatch):  # noqa: F811
    c, w = world
    r = _run(c, monkeypatch, w["semail"])
    assert r.exit_code == 0, r.output
    assert str(_named(c, w)) == str(w["signer"])


def test_someone_else_never_replaces_the_named_signer(world, monkeypatch):  # noqa: F811
    c, w = world
    before = _approvals(c, w)
    r = _run(c, monkeypatch, w["oemail"])
    assert r.exit_code == 1 and "Nothing was written" in r.output
    assert str(_named(c, w)) == str(w["signer"])
    assert _approvals(c, w) == before
