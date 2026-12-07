"""CI's cut of the engine's tests across runners (`bin/ci-shard`, goals/ci-engine-shards.yaml): every test lands
in exactly one shard, a file stays whole unless its tests are timed one by one, the runners carry even loads, and
the check refuses a suite where a test dropped out, ran twice, or a shard ran fewer tests than it was given."""

import importlib.machinery
import importlib.util
import json
import pathlib

REPO = pathlib.Path(__file__).resolve().parents[3]
_loader = importlib.machinery.SourceFileLoader("ci_shard", str(REPO / "bin" / "ci-shard"))
_spec = importlib.util.spec_from_loader("ci_shard", _loader)
assert _spec
shard = importlib.util.module_from_spec(_spec)
_loader.exec_module(shard)

IDS = [f"tests/test_{f}.py::test_{i}" for f in "abcdefg" for i in range(3)] + [
    "tests/api/test_h.py::test_x[1-2]"
]
SECONDS = {"tests/test_a.py": 90, "tests/test_b.py": 60, "tests/test_c.py": 50, "tests/test_d.py": 40}


def test_every_test_lands_in_exactly_one_shard_and_an_untimed_file_is_never_cut():
    shards = shard.deal(IDS, SECONDS, 3)
    assert sorted(sum(shards, [])) == sorted(IDS)
    homes = {}
    for k, s in enumerate(shards):
        for i in s:
            homes.setdefault(i.split("::")[0], set()).add(k)
    assert all(len(h) == 1 for h in homes.values())


def test_the_slowest_files_go_to_different_runners_and_the_loads_are_even():
    shards = shard.deal(IDS, SECONDS, 3)
    first = [{i.split("::")[0] for i in s} for s in shards]
    homes = [next(k for k, f in enumerate(first) if f"tests/test_{n}.py" in f) for n in "abc"]
    assert len(set(homes)) == 3
    # the four unknown files count as the average known one (60 s): 420 s in all, so 140 s a runner at best
    usual = sum(SECONDS.values()) / len(SECONDS)
    loads = [sum(SECONDS.get(f, usual) for f in files) for files in first]
    assert max(loads) - min(loads) <= usual


def test_the_cut_is_the_same_on_every_runner():
    assert shard.deal(IDS, SECONDS, 4) == shard.deal(list(IDS), dict(SECONDS), 4)


def test_more_runners_than_files_leaves_some_empty_and_drops_nothing():
    shards = shard.deal(IDS[:3], {}, 4)
    assert sorted(sum(shards, [])) == sorted(IDS[:3]) and sum(1 for s in shards if not s) == 3


def test_a_file_timed_test_by_test_is_spread_and_each_runner_keeps_the_suites_order():
    """test_copies.py took 307 s of 1750, one test 149 s of it: whole, it alone held a runner past ten minutes."""
    seconds = {"tests/test_a.py::test_0": 100, "tests/test_a.py::test_1": 100, "tests/test_a.py::test_2": 100}
    shards = shard.deal(IDS, seconds | {"tests/test_b.py": 10}, 3)
    assert sorted(sum(shards, [])) == sorted(IDS)
    assert sorted(k for k, s in enumerate(shards) for i in s if i.startswith("tests/test_a.py")) == [0, 1, 2]
    assert all(s == [i for i in IDS if i in s] for s in shards)


def test_a_timed_files_new_test_counts_as_its_files_average():
    units = shard.units(IDS[:3], {"tests/test_a.py::test_0": 30, "tests/test_a.py::test_1": 10})
    assert units == [(30, [IDS[0]]), (10, [IDS[1]]), (20, [IDS[2]])]


def _report(n, skipped=0):
    cases = "".join(
        f'<testcase classname="t" name="t{i}" file="tests/test_a.py" time="1.5"/>' for i in range(n)
    )
    return f'<testsuites><testsuite tests="{n}" skipped="{skipped}">{cases}</testsuite></testsuites>'


def _lay_out(tmp_path, cuts, suite=IDS, ran=None):
    for k, cut in enumerate(cuts, 1):
        d = tmp_path / str(k)
        d.mkdir()
        (d / "collected.txt").write_text("\n".join(suite) + "\n\n22 tests collected in 0.1s\n")
        (d / "assigned.txt").write_text("\n".join(cut) + "\n")
        (d / "report.xml").write_text(_report(len(cut) if ran is None else ran[k - 1]))
        (d / "coverage.data").write_bytes(b"")


def test_the_check_passes_a_suite_run_once(tmp_path, capsys):
    _lay_out(tmp_path, shard.deal(IDS, SECONDS, 3))
    assert shard.main(["check", "3", str(tmp_path)]) == 0
    assert f"every one of the {len(IDS)} tests ran once, across 3 shards" in capsys.readouterr().out


def test_the_check_fails_when_a_test_is_in_no_shard(tmp_path):
    cuts = shard.deal(IDS, SECONDS, 3)
    cuts[0] = cuts[0][1:]
    _lay_out(tmp_path, cuts)
    assert any("is in no shard" in p for p in shard.check(3, tmp_path))


def test_the_check_fails_when_a_test_is_in_two_shards(tmp_path):
    cuts = shard.deal(IDS, SECONDS, 3)
    cuts[1].append(cuts[0][0])
    _lay_out(tmp_path, cuts)
    assert any("ran in shards [1, 2]" in p for p in shard.check(3, tmp_path))


def test_the_check_fails_when_a_shard_ran_fewer_than_it_was_given(tmp_path):
    cuts = shard.deal(IDS, SECONDS, 2)
    _lay_out(tmp_path, cuts, ran=[len(cuts[0]) - 1, len(cuts[1])])
    assert any("ran" in p and "shard 1 was given" in p for p in shard.check(2, tmp_path))


def test_the_check_fails_when_runners_collected_different_suites_or_a_report_is_missing(tmp_path):
    cuts = shard.deal(IDS, SECONDS, 2)
    _lay_out(tmp_path, cuts)
    (tmp_path / "2" / "collected.txt").write_text("\n".join(IDS[:-1]))
    assert "shard 2 collected a different suite" in shard.check(2, tmp_path)
    (tmp_path / "2" / "report.xml").unlink()
    assert shard.main(["check", "2", str(tmp_path)]) == 1


def test_durations_sum_each_file_from_the_reports(tmp_path):
    (tmp_path / "r.xml").write_text(_report(4))
    assert shard.durations([tmp_path / "r.xml"]) == {"tests/test_a.py": 6.0}
    assert json.loads(json.dumps(shard.durations([tmp_path / "r.xml"]))) == {"tests/test_a.py": 6.0}


def test_a_file_over_the_cut_is_timed_test_by_test_under_its_pytest_ids(tmp_path):
    cases = (
        '<testcase classname="tests.test_a" name="test_x[p-1]" file="tests/test_a.py" time="100"/>'
        '<testcase classname="tests.test_a.TestY" name="test_z" file="tests/test_a.py" time="30"/>'
        '<testcase classname="tests.api.test_b" name="test_w" file="tests/api/test_b.py" time="5"/>'
    )
    (tmp_path / "r.xml").write_text(f"<testsuites><testsuite tests='3'>{cases}</testsuite></testsuites>")
    assert shard.durations([tmp_path / "r.xml"], cut=120) == {
        "tests/api/test_b.py": 5.0,
        "tests/test_a.py::TestY::test_z": 30.0,
        "tests/test_a.py::test_x[p-1]": 100.0,
    }


def test_the_committed_durations_name_real_test_files():
    seconds = json.loads((REPO / ".github" / "ci-durations.json").read_text())
    engine = REPO / "packages" / "engine"
    assert seconds and all((engine / f.split("::")[0]).is_file() for f in seconds)


def test_the_check_fails_when_a_shard_left_no_coverage(tmp_path):
    """A shard whose tests failed once uploaded no coverage, and the floor was read off the other shards alone."""
    _lay_out(tmp_path, shard.deal(IDS, SECONDS, 3))
    (tmp_path / "2" / "coverage.data").unlink()
    assert shard.check(3, tmp_path) == [f"no coverage.data from {tmp_path / '2'}"]


# The browser tests (Playwright) are dealt by the same `pick`, a spec file whole, and told to the runner as file patterns (16 Nov 2026).
REPORT = {
    "suites": [
        {
            "title": "a.spec.ts",
            "specs": [
                {
                    "file": "a.spec.ts",
                    "title": "one",
                    "tests": [{"projectName": "steps", "results": [{"duration": 1500}]}],
                },
                {
                    "file": "a.spec.ts",
                    "title": "two",
                    "tests": [{"projectName": "steps", "results": [{"duration": 500}, {"duration": 250}]}],
                },
            ],
            "suites": [
                {
                    "specs": [
                        {
                            "file": "../e2e/b.spec.ts",
                            "title": "three",
                            "tests": [{"projectName": "journey", "results": []}],
                        }
                    ]
                }
            ],
        }
    ]
}


def test_a_playwright_list_is_ids_the_picker_deals_and_a_spec_file_stays_whole(tmp_path):
    f = tmp_path / "list.json"
    f.write_text(json.dumps(REPORT))
    ids = shard.pw_collect(f)
    assert ids == ["a.spec.ts::steps::one", "a.spec.ts::steps::two", "../e2e/b.spec.ts::journey::three"]
    shards = shard.deal(ids, {}, 2)
    assert sorted(sum(shards, [])) == sorted(ids)
    assert sum(1 for s in shards if any(i.startswith("a.spec.ts") for i in s)) == 1


def test_the_patterns_name_each_file_once_after_a_slash_so_one_file_never_matches_another():
    import re

    args = shard.pw_args(["gate.spec.ts::steps::x", "gate.spec.ts::steps::y", "../e2e/b.spec.ts::journey::z"])
    assert len(args) == 2
    first, second = (re.compile(a) for a in args)
    assert first.search("/repo/apps/web/tests/gate.spec.ts")
    assert not first.search("/repo/apps/web/tests/gate-password.spec.ts")
    assert second.search("/repo/apps/web/e2e/b.spec.ts")


def test_a_pattern_names_the_folder_too_so_a_holdout_copy_of_the_same_name_is_another_file():
    """`tests/u140-x.spec.ts` and `tests/holdout/u140-x.spec.ts` are two files of one name. A pattern ending
    `/u140-x.spec.ts$` matched both, so each shard ran the other's file as well and `check` said every one of those
    tests ran twice: the browser run's last job was red every night from 18 Nov 2026 with no test failing."""
    import re

    plain, held = (
        re.compile(a) for a in shard.pw_args(["u140-x.spec.ts::steps::x", "holdout/u140-x.spec.ts::steps::x"])
    )
    assert plain.search("/repo/apps/web/tests/u140-x.spec.ts")
    assert not plain.search("/repo/apps/web/tests/holdout/u140-x.spec.ts")
    assert held.search("/repo/apps/web/tests/holdout/u140-x.spec.ts")
    assert not held.search("/repo/apps/web/tests/u140-x.spec.ts")


def test_a_files_seconds_are_every_test_it_ran_retries_in(tmp_path):
    f = tmp_path / "results.json"
    f.write_text(json.dumps(REPORT))
    assert shard.pw_durations([f]) == {"../e2e/b.spec.ts": 0.0, "a.spec.ts": 2.2}
