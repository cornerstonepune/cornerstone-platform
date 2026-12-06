# Independent review of loop PR 11 (0.8.6), 6 Dec 2026

Fresh subagent, correctness only, reviewed at commit `3f0f7af` in `~/loop-0.8.6`. Each finding was reproduced in a scratch repository unless marked "by reading". NONE is fixed yet. Fix 1 to 3 before installing; the rest before or right after.

| # | Where | What is wrong | Smallest fix |
|---|---|---|---|
| 1 | `scripts/loop` `ticket_checks` | Runs the first backticked text on any tick line as a command. Open ticket #966 has a tick line that starts with `--estimate`, so `loop finish 966` would fail every try. A line whose command is not first is silently dropped | Accept only the template's shape: a tick line that starts with a backticked command followed by "pass"; anything else falls back to the repository's three commands |
| 2 | `check_pr.py` budget (the block taken from this repository) | Sums every builder commit, so a retry that rewrites lines counts them twice (150 net lines reported as 350) | Count the net diff on the builder's files from Plan-base to HEAD |
| 3 | `scripts/loop` `save_approval` | If the approval PR's checks are red it says nothing more, and main no longer holds the approval. Certain on first use in any repository whose rule file is not refreshed (this one) | Print "the approval is NOT on main: PR is red, tell the coordinator"; `loop doctor` flags a rule file that differs from the plugin's |
| 4 | `hooks/stop_check.py` | Reflog scan counts commits the session did not make: an approval made from the owner's terminal; a `commit (merge)` row (shows no files) | Match only `commit:`, `commit (amend):`, `commit (initial):`; skip subjects starting "Approve wireframes:" |
| 5 | `scripts/loop` `prepare` | Rebuild path (`--fresh`, or folder deleted) with a failed setup leaves the old state file; the next build reuses a folder that was never set up | Clear the state before `install_deps`; make the test assert it |
| 6 | `scripts/loop` scoreboard | State keyed by the sentence, so two lines with the same sentence collide and can print a false RED that sticks | CI rule 6 rejects duplicate sentences |
| 7 | `scripts/loop` scoreboard | `expect` as a number or null crashes the whole board | Turn `expect` into text first |
| 8 | `scripts/loop` `cmd_build` (by reading) | The builder may only run programs named in `.loop.json`; a ticket check starting with another program (`bin/…`, `make`) is refused | Add the first word of each ticket check to the allowed programs |
| 9 | `scripts/loop` `ci_wait` (by reading) | If `gh pr checks` errors, no rows means green, so an approval could merge unchecked; the 60-minute timeout is an uncaught traceback | No rows after the watch is red; catch the timeout as red |
| 10 | `scripts/loop` `install_deps` | Installs in every tracked lockfile folder, fixtures and docs included; a file like `my-package-lock.json` raises KeyError. Safe in this repository today (one lockfile) | Pathspecs `name` and `*/name` only |
| 11 | `check_pr.py` layout rule | Misses `toHaveStyle(`, `toHaveClass(`, `.screenshot(`, `toMatchImageSnapshot`, `getClientRects`; flags a mock or a comment that only mentions a measurement | Add those; skip comment lines |
| 12 | Wording | Run skill says "after 2 failures" while a repository's own `.loop.json` may still say 3: say "when `loop finish` says out of attempts". `agents/rescuer.md` still says 3. `loop finish` prints "Rescue once" again after a failed rescue (set `rescued` before the message). `check_pr.py` comments name `loop run-ticket`, which does not exist | As stated |

Traced and held: every failure point in the approval save leaves the checkout on main; `st` is always set before use; the approval-only exemption works; reflog times are real.

Not verified by the reviewer: real `gh` output and exit codes; two builds calling `prepare()` at once; the few seconds an approval from main flips the shared checkout to another branch while a planning session may be committing in it. (The JSON fields from `claude -p` and the Playwright call in `loop shots` were both checked for real in the writing session.)
