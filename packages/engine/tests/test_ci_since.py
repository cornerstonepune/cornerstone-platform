"""`bin/ci-since`: what a merge to main may take as already proved (ADR 0325). A small repository and a stand-in for `gh`, no GitHub."""

import json
import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "bin" / "ci-since"
REPO = "school/platform"


class World:
    def __init__(self, root):
        self.root, self.facts = root, {"green": [], "pulls": {}, "runs": {}}
        self.git("init", "-q", "-b", "main")
        self.commit("a.txt", "one")

    def git(self, *args):
        who = ("-c", "user.name=t", "-c", "user.email=t@example.test")
        return subprocess.run(["git", *who, *args], cwd=self.root, check=True, capture_output=True, text=True).stdout.strip()  # fmt: skip

    def commit(self, name, text):
        (self.root / name).write_text(text)
        self.git("add", name)
        self.git("commit", "-qm", text)
        return self.git("rev-parse", "HEAD")

    def merge(self, branch, *how):
        head = self.git("rev-parse", branch)
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", *(how or ("--no-ff", "-m", "merge")), branch)
        if how:
            self.git("commit", "-qm", "squashed")
        sha = self.git("rev-parse", "HEAD")
        self.facts["pulls"][sha] = head
        return sha, head

    def ask(self, sha):
        """`gh api <path> --jq <query>`, answering what the query would pick."""
        gh = self.root / ".git" / "gh"
        gh.write_text(f"""#!/usr/bin/env python3
import json, re, sys
facts = json.loads({json.dumps(json.dumps(self.facts))})
path = sys.argv[2]
if "branch=main" in path:
    print("\\n".join(facts["green"]))
elif m := re.search(r"commits/(\\w+)/pulls", path):
    print(facts["pulls"].get(m[1], ""))
elif m := re.search(r"workflows/(\\w+)\\.yml/runs\\?head_sha=(\\w+)", path):
    print(facts["runs"].get(m[2], {{}}).get(m[1], ""))
""")
        gh.chmod(0o755)
        env = {**os.environ, "PATH": f"{gh.parent}:{os.environ['PATH']}"}
        out = subprocess.run([SCRIPT, REPO, sha], cwd=self.root, env=env, check=True, capture_output=True, text=True).stdout  # fmt: skip
        return dict(line.split("=", 1) for line in out.splitlines())


@pytest.fixture
def world(tmp_path):
    return World(tmp_path)


def change(world, name="b.txt"):
    world.git("checkout", "-q", "-b", "change")
    return world.commit(name, "two")


@pytest.mark.parametrize("how", [(), ("--squash",)])
def test_a_merge_of_the_very_files_its_pull_request_passed_on_is_proven(world, how):
    start = world.git("rev-parse", "main")
    change(world)
    sha, head = world.merge("change", *how)
    world.facts |= {"green": [start], "runs": {head: {"ci": "success", "loop": "success"}}}
    assert world.ask(sha) == {"base": start, "proven": "true"}


@pytest.mark.parametrize("runs", [{}, {"ci": "success"}, {"ci": "success", "loop": "failure"}, {"ci": "", "loop": "success"}])  # fmt: skip
def test_a_pull_request_with_a_check_missing_red_or_running_proves_nothing(world, runs):
    start = world.git("rev-parse", "main")
    change(world)
    sha, head = world.merge("change")
    world.facts |= {"green": [start], "runs": {head: runs}}
    assert world.ask(sha) == {"base": start, "proven": "false"}


def test_a_branch_that_lacked_mains_newest_commit_proves_nothing(world):
    """Its checks never saw the two changes together."""
    change(world)
    world.git("checkout", "-q", "main")
    newer = world.commit("c.txt", "three")
    sha, head = world.merge("change")
    world.facts |= {"green": [newer], "runs": {head: {"ci": "success", "loop": "success"}}}
    assert world.ask(sha) == {"base": newer, "proven": "false"}


def test_a_merge_on_top_of_a_red_one_is_counted_from_the_last_green_commit(world):
    """The red merge's files are this run's to test again, so it cannot reach live behind a small change."""
    green = world.git("rev-parse", "main")
    world.commit("money.txt", "broken")
    change(world)
    sha, head = world.merge("change")
    world.facts |= {"green": [green], "runs": {head: {"ci": "success", "loop": "success"}}}
    assert world.ask(sha) == {"base": green, "proven": "false"}


def test_the_newest_green_commit_is_the_newest_on_main_not_the_last_to_finish(world):
    old = world.git("rev-parse", "main")
    new = world.commit("c.txt", "three")
    tip = world.commit("d.txt", "four")
    for order in ([old, new], [new, old]):
        world.facts["green"] = order
        assert world.ask(tip)["base"] == new


def test_no_answer_from_github_means_no_base(world):
    assert world.ask(world.commit("b.txt", "two")) == {"base": "", "proven": "false"}
