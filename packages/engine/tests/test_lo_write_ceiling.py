"""A lo-write run's spend ceiling: 1.3x its forecast, never less than one job's worst case (11 Dec 2026: a one-line G3 run
forecast ₹4, stopped at ₹5 before its validator's call and wrote nothing)."""

import dataclasses

from engine.w1_bank import cli_lo_write, lo_write


def _forecast(**over):
    base = {f.name: 0 for f in dataclasses.fields(lo_write.Forecast)}
    return lo_write.Forecast(**{**base, **over})


def test_a_one_job_run_may_spend_its_worst_case():
    f = _forecast(jobs=1, inr=4.0, worst_inr=7.0)
    assert cli_lo_write.ceiling_of(f) == 7.0


def test_a_long_run_keeps_its_ceiling_at_one_point_three_times_the_forecast():
    f = _forecast(jobs=16, inr=67.0, worst_inr=111.0)
    assert cli_lo_write.ceiling_of(f) == 1.3 * 67.0
