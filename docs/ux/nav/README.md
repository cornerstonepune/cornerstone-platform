# Can people find things? The console's map and its score

`docs/ux/GOAL.md` scores a page. This scores the way between pages: whether a founder, a coordinator or an educator who was never
trained gets from the first screen to a job.

| File | What it does |
|---|---|
| `crawl.mjs` | Signs in as one role on a school that is not live, opens every place that can be reached, presses every button that opens something, and writes the map: every place, every door, what each shows. Playwright. It refuses a live address: it presses buttons. |
| `jobs.json` | 51 everyday jobs in plain words: who does it, how often, how many clicks it may take, and what on the map counts as "there". The one file to edit when a job is missing or a target moves. |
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
