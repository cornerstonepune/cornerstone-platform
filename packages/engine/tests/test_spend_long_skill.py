"""A skill whose case and answer are long is priced as long (9 Dec: the first lesson eval was priced at Rs 134 and stopped at Rs 290)."""

from engine.core import settings, skill_spec
from engine.skills import spend


class _Conn:
    pass


def test_a_long_skill_costs_more_than_a_short_one(monkeypatch):
    prices = {"claude-sonnet-5-5": {"in": 300, "out": 1500}, "claude-opus-5-5": {"in": 500, "out": 2500}}
    monkeypatch.setattr(settings, "config", lambda conn, key, **_: prices if key == "llm.prices" else None)
    lesson = skill_spec.read(settings.SEED / "skills" / "lesson")
    short = {**lesson, "est_case_chars": 1500, "est_out_tokens": 400, "est_validator_out_tokens": 400}
    for validator in (False, True):
        assert spend.price(_Conn(), lesson, validator) > 2 * spend.price(_Conn(), short, validator)
