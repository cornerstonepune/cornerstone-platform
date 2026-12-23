# Can people find things? The rule, the console's map and its score

## The rule (ADR 0294)

Nobody should need training to use the console. Every change to a console or parent screen keeps these five:

1. **Act where you look.** What is done to a family, child, class, staff member, test or lesson is done on its own page.
2. **One home.** Each thing has one page. Don't add a second; add to the one it has. `pages.json` says which.
3. **Two presses, three at most,** from My day to any everyday job.
4. **Plain words.** The words a teacher would use, and only the text and choices the job needs.
5. **Nothing gets harder.** Before a screen change is done, do the everyday jobs it touches (`jobs.json`, `ways.json`). A new feature adds its own jobs.

When a change moves a door, CI names the job it broke. Put the door back, or write the new way in `ways.json` if it is as short. When a change adds a page, CI
asks which thing it is about; most often the answer is to put it on that thing's home and not add the page.

To do a role's jobs on your own copy: `cd apps/web && NAV_PASSWORD=… node ../../docs/ux/nav/jobs-walk.mjs --role educator --email walk.educator@example.test`.

## The files

`docs/ux/GOAL.md` scores a page. This scores the way between pages: whether a founder, a coordinator or an educator who was never
trained gets from the first screen to a job.

| File | What it does |
|---|---|
| `crawl.mjs` | Signs in as one role on a school that is not live, opens every place that can be reached, presses every button that opens something, and writes the map: every place, every door, what each shows. Playwright. It refuses a live address: it presses buttons, and settles some of what waits (answers to check). Seed a fresh school for each map. |
| `jobs.json` | 51 everyday jobs in plain words: who does it, how often, how many clicks it may take, and what on the map counts as "there". The one file to edit when a job is missing or a target moves. |
| `pages.json` | Every page, under the one thing it is about, with that thing's home. |
| `ways.json` | The presses each job takes, for each role that does it. Written by `score.py --ways` from a map, which keeps a way that still stands and is as short, or by hand. A step's `type` is what to type in the field it presses. |
| `check.mjs` | Holds pages, jobs and ways to the rule, without a browser. In CI's `web` job. |
| `jobs-walk.mjs` | Does each job the way it is written, on a pull request's own made-up school, where something always waits. In CI's `walk as everyone`. |
| `score.py` | Shortest way to each job on the map (NetworkX), pages more than 3 clicks away, choices on a page, one place with many names. |
| `things.py` | For each thing in the school (family, child, class, staff member, test, lesson), which of its jobs can be done from its own page. |
| `walkers.py` | First-time users: a small language model gets a job in plain words and what is on the screen, and presses until it thinks it is there. It walks the map, never the site. |
| `remap.py` | A proposed arrangement, tried on the map before anyone builds it. `score.py`, `things.py` and `walkers.py` read its output like any other map. |

## The four numbers

| Number | What it says | How |
|---|---|---|
| Reach | the job is within its click limit | share of jobs, the frequent ones counting more (`often`) |
| Own page | what is done to a thing is done on its page | share of `things.py` actions found on the thing's own page |
| First-timer | a newcomer gets there | share of walks that arrive |
| Calm | the first screen does not shout | share of places with at most 20 things to press (the menu left out) and at most 150 words on the first screen |

The console's score is their average. The limits (2 or 3 clicks, 20 things to press, 150 words) are ours, not a published standard. Clicks
alone say little: Nielsen Norman Group finds no data behind the "3-click rule" and asks whether the words lead the right way, which is
what the walkers are for. Lostness is Smith's (1996).

## What it cannot say

- The walkers are not educators. They compare two arrangements; they do not say how many real people get lost. Five jobs with two
  educators beside you beat them.
- A walker reads names, not pixels: size, colour and place on the screen do not reach it.
- The made-up school decides what is on the map: a door that shows only when something waits (a note to sign) is missing when nothing waits.

## Run it

```
# a site on the made-up school (deploy/staging/seed_demo.py), never live
cd apps/web && NAV_PASSWORD=… node ../../docs/ux/nav/crawl.mjs --role founder --email walk.founder@example.test --out /tmp/nav --lanes 3 [--resume]
uv run --with networkx python docs/ux/nav/score.py /tmp/nav --json /tmp/nav/score.json
python3 docs/ux/nav/things.py /tmp/nav
GEMINI_API_KEY=… uv run --with networkx python docs/ux/nav/walkers.py /tmp/nav --out /tmp/nav/walks.json --runs 1
```

A role's map takes about 20 minutes; the walks about 10 minutes a role on the free tier.
