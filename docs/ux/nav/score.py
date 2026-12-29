#!/usr/bin/env python3
"""Reads the maps crawl.mjs wrote and jobs.json, and measures how hard the console is to find your way around (docs/ux/nav/README.md).
    uv run --with networkx python docs/ux/nav/score.py <dir with map-*.json> [--json out.json]
Three things, none of them an opinion: how many clicks each real job takes from the first page (shortest path on the map), whether
each thing in the school (a family, a child, …) can be acted on from its own page, and which names lie (one place, two names)."""

import collections
import itertools
import json
import pathlib
import re
import sys

import networkx as nx

HERE = pathlib.Path(__file__).parent
WINDOW_KEYS = {"tab", "view", "show", "section", "new", "span"}


def place_of(href: str, routes: list) -> str | None:
    """The same rule as placeOf in crawl.mjs."""
    from urllib.parse import parse_qsl, urlsplit

    u = urlsplit(href)
    if u.scheme and u.scheme != "http":
        return None
    r = next((r for r, rx in routes if rx.fullmatch(u.path)), None)
    if not r:
        return None
    one = {"drawer", "t", "r", "with", "cls", "set", "topic", "preview", "make", "item", "approve", "head"}
    q = []
    asked = dict(parse_qsl(u.query))
    over = "drawer" in asked or ":" in asked.get("open", "")
    for k, v in asked.items():
        if over and k in ("show", "view"):
            continue
        if k in WINDOW_KEYS:
            q.append(f"{k}={v if re.fullmatch('[A-Za-z-]{1,24}', v) else '*'}")
        elif k in one:
            q.append(f"{k}={v if v in ('new', 'email', 'sheet') else '*'}")
        elif k == "open":
            q.append(f"open={v.split(':')[0][:20]}{':*' if ':' in v else ''}")
        elif k == "day" and r == "/my-day":
            q.append("day=*")
    return r + ("?" + "&".join(sorted(q)) if q else "")


def graph(m: dict) -> nx.DiGraph:
    """Every place, and every place with one thing opened on it ("/work> New event"), with an edge per press."""
    routes = [(r, re.compile("/?" + re.sub(r"\\\[[^\]]+\\\]", "[^/]+", re.escape(r)).lstrip("/"))) for r in m["routes"]]
    g = nx.DiGraph(home=m["home"], routes=routes)

    mapped = {place_of(p, routes) or p for p, r in m["places"].items() if not r.get("error")}

    def link(src: str, c: dict) -> None:
        if c.get("href", "") and c["href"].startswith("/"):
            to = place_of(c["href"], routes)
            if to and to != src and (not g.has_edge(src, to) or g[src][to]["row"] and not c["row"]):  # a row is called by its first link, its name
                g.add_edge(src, to, name=c["name"], region=c["region"], row=c["row"], y=c["y"])

    for p, r in m["places"].items():
        p = place_of(p, routes) or p
        if r.get("error") or p in g and "controls" in g.nodes[p]:
            continue
        g.add_node(p, url=r["url"], title=r.get("title"), window=r.get("window"), words=r.get("words", 0), first=r.get("firstWords", 0), tall=r.get("tall"), landed=r.get("landed"), controls=r["controls"], text=r.get("text", ""), heads=r.get("heads", []))
        for c in r["controls"]:
            link(p, c)
        for o in r["opens"]:
            if o.get("failed") or not o.get("controls") and not o.get("to"):
                continue
            if o.get("to") and (to := place_of(o["to"], routes) or o["to"]) != p and (to in mapped or not o.get("controls")):
                g.add_edge(p, to, name=o["name"], region=o["region"], row=o["row"], y=o.get("y", 0))
                continue
            sub = f"{p}> {o['name']}"
            g.add_node(sub, title=r.get("title"), window=o.get("window"), words=o.get("words", 0), first=0, controls=o["controls"], sub=True, text="", heads=[])
            g.add_edge(p, sub, name=o["name"], region=o["region"], row=o["row"], y=o.get("y", 0), tick=o["kind"] == "field")
            for c in o["controls"]:
                link(sub, c)
    return g


def choices(node: dict) -> int:
    """How many different things a person could press here, the menu and the top bar left out. A list counts once: its rows' names are one
    choice, and each button its rows share is one."""
    mine = [c for c in node["controls"] if not c.get("off") and c["region"] not in ("menu", "bar") and c["name"]]
    first = collections.Counter(c["name"].split()[0] for c in mine if c["row"])
    return len({(c["region"], c["name"]) if not c["row"] else ("row", c["name"].split()[0] if first[c["name"].split()[0]] > 2 else "") for c in mine})


CALM = (20, 150)  # things to press on the page itself, words on its first screen: our own line, not a standard


def done(g: nx.DiGraph, job: dict, n: str) -> bool:
    """Whether the job can be done at this place: one of its `done` lines names the place and, where it asks for one, a button on it."""
    node = g.nodes[n]
    if "controls" not in node or (node.get("landed") or n).startswith("/refused") or re.match("Not yours|This page could", node.get("title") or ""):
        return False
    return any(
        re.search(where, n) and (not what or any(re.search(what, c["name"]) and c["name"] != job.get("not") and c["region"] not in ("menu", "bar") for c in node["controls"]))
        for where, what in job["done"]
    )


def reach(g: nx.DiGraph, job: dict, start: str) -> tuple[int | None, list]:
    ends = [path for n, path in nx.single_source_shortest_path(g, start).items() if done(g, job, n)]
    best = min(ends, key=len, default=[])
    return (len(best) - 1 if best else None), best


def way(g: nx.DiGraph, job: dict, start: str) -> list[dict] | None:
    """The job's shortest way as presses, for ways.json: of two as short, the one through the menu and the tabs, which every school has, before one through
    a row that is there only while something waits. A family's or a child's name is written as "a name in the list"."""
    calm = {"menu": 0, "bar": 0, "tabs": 0.001, "window": 0.001}
    dist, paths = nx.single_source_dijkstra(g, start, weight=lambda a, b, d: 1 + calm.get(d["region"], 0.03 if d["row"] else 0.01))
    ends = [n for n in paths if done(g, job, n)]
    if not ends:
        return None
    path = paths[min(ends, key=dist.get)]
    out = []
    for a, b in itertools.pairwise(path):
        d, rows = g[a][b], [c["name"] for c in g.nodes[a].get("controls", []) if c["row"] and c["name"]]
        name = re.sub(r"[\d,]+", "#", d["name"])
        person = d["row"] and sum(r.split()[0] == d["name"].split()[0] for r in rows) < 3 and re.search(r"\[id\]|open=(family|person|child):", b)
        out.append({"press": "a name in the list" if person else re.sub(r"^.*(?=: account$)", "Your name", name), "to": re.sub(r"(?<=> ).*(?=: account)", "Your name", b), **({"row": True} if d["row"] and d["region"] in ("page", "panel") else {})})
    return out


def main() -> None:
    folder = pathlib.Path(sys.argv[1])
    jobs = json.loads((HERE / "jobs.json").read_text())
    out: dict = {"roles": {}, "jobs": []}
    ways: dict = {}
    old = pathlib.Path(sys.argv[sys.argv.index("--ways") + 1]) if "--ways" in sys.argv else None
    written = json.loads(old.read_text()) if old and old.exists() else {}
    for role in ("founder", "coordinator", "educator"):
        f = folder / f"map-{role}-1440.json"
        if not f.exists():
            continue
        m = json.loads(f.read_text())
        g = graph(m)
        real = [n for n, d in g.nodes(data=True) if "controls" in d and not d.get("sub") and not (d.get("landed") or "").startswith("/refused")]
        far = nx.single_source_shortest_path_length(g, g.graph["home"])
        routes = {n.split("?")[0] for n in real}
        near = collections.defaultdict(lambda: 99)
        for n in real:
            near[n.split("?")[0]] = min(near[n.split("?")[0]], far.get(n, 99))
        names = collections.defaultdict(collections.Counter)  # a place -> the words that lead to it
        leads = collections.defaultdict(set)  # a word -> the places it leads to
        for a, b, d in g.edges(data=True):
            if not d["row"] and "> " not in b:
                label = re.sub(r"[\d,()·₹%]+", "", d["name"]).strip()
                names[b][label] += 1
                leads[label].add(b.split("?")[0])
        out["roles"][role] = {
            "places": len(real), "pages": len(routes), "controls": sum(len(g.nodes[n]["controls"]) for n in real), "openers": sum(1 for _, d in g.nodes(data=True) if d.get("sub")),
            "deep": sorted((p, k) for p, k in near.items() if k > 3), "calm": round(sum(choices(g.nodes[n]) <= CALM[0] and g.nodes[n]["first"] <= CALM[1] for n in real) / len(real), 3), "avg_choices": round(sum(choices(g.nodes[n]) for n in real) / len(real), 1),
            "crowded": sorted(((choices(g.nodes[n]), n) for n in real), reverse=True)[:12], "wordy": sorted(((g.nodes[n]["words"], n) for n in real), reverse=True)[:12],
            "many_names": {p: dict(c) for p, c in names.items() if len(c) > 2}, "one_name_many_places": {w: sorted(p) for w, p in leads.items() if len(p) > 1 and w},
        }
        for j in jobs:
            if role not in j["who"]:
                continue
            k, path = reach(g, j, g.graph["home"])
            if k is not None:
                best, had = way(g, j, g.graph["home"]), written.get(role, {}).get(j["id"])
                # a way written already stays while it stands and is as short: a map finds one through whoever is absent today, a person wrote one that is there every day
                stands = had is not None and len(had) <= len(best) and all(s["to"] in g or "type" in s for s in had)
                ways.setdefault(role, {})[j["id"]] = had if stands else best
            steps = [g[a][b]["name"] for a, b in itertools.pairwise(path)]
            out["jobs"].append({"id": j["id"], "role": role, "area": j["area"], "say": j["say"], "often": j["often"], "max": j["max"], "clicks": k, "ok": k is not None and k <= j["max"], "path": path, "steps": steps,
                                "choices": [choices(g.nodes[n]) for n in path[:-1] if "controls" in g.nodes[n]]})
    if "--json" in sys.argv:
        pathlib.Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps(out, indent=1, ensure_ascii=False))
    if "--ways" in sys.argv:  # one job a line, so a change to one is one line of a diff
        rows = [f' {json.dumps(r)}: {{\n' + ",\n".join(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in w.items()) + "\n }" for r, w in ways.items()]
        pathlib.Path(sys.argv[sys.argv.index("--ways") + 1]).write_text("{\n" + ",\n".join(rows) + "\n}\n")
    for r, d in out["roles"].items():
        print(f"{r}: {d['places']} places on {d['pages']} pages, {d['controls']} controls, {d['openers']} openers, {d['avg_choices']} choices a page; more than 3 clicks away: {len(d['deep'])}")
    for j in out["jobs"]:
        print(f"{'ok ' if j['ok'] else 'NO '} {j['role'][:5]:5} {j['id']:17} {j['clicks']}/{j['max']}  {' → '.join(s[:28] for s in j['steps'])}")


if __name__ == "__main__":
    main()
