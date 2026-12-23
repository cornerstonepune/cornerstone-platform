#!/usr/bin/env python3
"""First-time users on the map (docs/ux/nav/README.md): for every job in jobs.json, a model that has never seen the console gets the job in
plain words and what is on the screen in front of it, and presses things until it thinks it has arrived. Nothing real is pressed: it walks
the map crawl.mjs made. Measures what clicks alone cannot: whether the words on the screen lead a newcomer the right way.
    GEMINI_API_KEY=… uv run --with networkx python docs/ux/nav/walkers.py <dir with maps> --out walks.json [--runs 3] [--ids a,b]"""

import collections
import concurrent.futures as cf
import json
import os
import pathlib
import re
import sys
import threading
import time
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import networkx as nx
from score import graph, place_of, reach

MODELS = os.environ.get("NAV_MODEL", "gemini-3.5-flash-lite,gemini-3.1-flash-lite").split(",")  # the next one is asked when one is busy
WHO = {
    "founder": "a founder of a small school in Pune. You run the school and are busy",
    "coordinator": "an academic coordinator at a small school in Pune, looking after several classes and their educators",
    "educator": "a class educator at a small school in Pune. You are good with children and not very used to computers",
}
SPENT = {"in": 0, "out": 0}
BUSY: list[str] = []
RATE = float(os.environ.get("NAV_PER_MINUTE", "13"))  # calls a minute to one model: the free tier allows 15
TURN = {m: 0.0 for m in MODELS}
LOCK = threading.Lock()


def turn() -> str:
    """The model whose next free moment comes first, waited for."""
    with LOCK:
        m = min(TURN, key=TURN.get)
        at = max(time.time(), TURN[m])
        TURN[m] = at + 60 / RATE
    time.sleep(max(0, at - time.time()))
    return m


def ask(prompt: str) -> dict:
    body = {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"temperature": 0.8, "responseMimeType": "application/json"}}
    for _ in range(20):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{turn()}:generateContent"
        try:
            r = urllib.request.Request(url, json.dumps(body).encode(), {"content-type": "application/json", "x-goog-api-key": os.environ["GEMINI_API_KEY"]})
            d = json.load(urllib.request.urlopen(r, timeout=12))
            SPENT["in"] += d["usageMetadata"].get("promptTokenCount", 0)
            SPENT["out"] += d["usageMetadata"].get("candidatesTokenCount", 0)
            got = json.loads(d["candidates"][0]["content"]["parts"][0]["text"])
            return got[0] if isinstance(got, list) else got
        except (urllib.error.URLError, TimeoutError, KeyError, ValueError, IndexError) as e:
            BUSY.append(str(e)[:60])
    raise SystemExit("the model did not answer twenty times running: stopped")


def screen(g: nx.DiGraph, n: str, frame: list, found: dict | None = None) -> tuple[str, list]:
    """What a person sees: the title, some of the words, and what can be pressed (a long list shown by its first rows)."""
    node = g.nodes[n]
    menu = [c for c in node["controls"] if c["region"] in ("menu", "bar")] or ([] if node.get("window") else frame)
    lines, picks, rows, seen = [], [], {}, set()
    if found:  # a name was typed in this page's search: its row is what the list shows now
        picks.append(found)
        lines.append(f"1. [list row] {found['name']}")
    for c in [*menu, *[c for c in node["controls"] if c["region"] not in ("menu", "bar")]]:
        if c.get("off") or not c["name"] or re.match(r'What ".*" means|Skip to|Fold menu|Expand the menu', c["name"]):
            continue
        key = (c["region"], c["name"])
        if key in seen:
            continue
        seen.add(key)
        if c["row"]:
            kind = re.sub(r"[0-9a-f-]{36}|\d+", "#", c.get("href") or c["kind"])[:50]
            rows[kind] = rows.get(kind, 0) + 1
            if rows[kind] > 4:
                continue
        picks.append(c)
        where = {"menu": "left menu", "bar": "top bar", "tabs": "tab", "window": "window", "panel": "side panel"}.get(c["region"], "list row" if c["row"] else "page")
        here = c["region"] in ("menu", "tabs") and c.get("href", "").startswith("/") and place_of(c["href"], g.graph["routes"]) == n
        lines.append(f"{len(picks)}. [{where}{', type here' if c['kind'] == 'field' else ''}{', you are on this one now' if here else ''}] {c['name'][:70]}")
    head = f"Window open: {node['window']}\n" if node.get("window") else ""
    return f"Page: {node.get('title')}\n{head}Some of its words: {node.get('text', '')[:700]}\n\nYou can press:\n" + "\n".join(lines[:130]), picks[:130]


def there(g: nx.DiGraph, job: dict, n: str) -> bool:
    k, _ = reach(g.subgraph([n]), job, n)
    return k == 0


def walk(g: nx.DiGraph, role: str, job: dict, best: int | None, frame: list) -> dict:
    at, trail, notes, visited, back, found = g.graph["home"], [], [], [g.graph["home"]], [], None
    for _ in range(9):
        if trail and there(g, job, at):
            break
        words, picks = screen(g, at, frame, found)
        found = None
        got = ask(
            f"You are {WHO[role]}. This is your first day with the school's software: nobody trained you. Your job: {job['say']}\n\n{words}\n\n"
            + (f"So far you: {'; '.join(notes[-6:])}\n" if notes else "")
            + 'Answer as JSON: {"press": <number of the thing you press next, 0 to go back, -1 if this screen is where you do the job, -2 to give up>, "sure": <1 to 7, how sure you are it is right>, "why": "<under 12 words>"}'
        )
        try:
            i = int(got.get("press", -2))
        except (TypeError, ValueError):
            i = -2
        if i in (-1, -2) or i > len(picks):
            trail.append({"from": at, "press": {-1: "says: here", -2: "gave up"}.get(i, "?"), "sure": got.get("sure"), "why": got.get("why")})
            break
        if i == 0:
            to, name = (back.pop() if back else at), "back"
        else:
            c = picks[i - 1]
            name = c["name"]
            if c["kind"] == "field" and re.match("Search|Find", name):  # typing a name: the bar offers that child or family, a list keeps its row
                home = {"Children": "/growth/[id]", "Families": "/setup/families/[id]", "Money": "/setup/families/[id]"}.get(job["area"])
                if c["region"] == "bar" and home in g and "controls" in g.nodes[home]:
                    trail.append({"from": at, "press": "search: the name", "to": home, "sure": got.get("sure"), "why": got.get("why")})
                    notes.append(f"typed the name in the search and opened {g.nodes[home].get('title')}")
                    back.append(at)
                    at = home
                    visited.append(at)
                else:
                    if c["region"] != "bar" and home in g and "controls" in g.nodes[home] and at.split("?")[0] in ("/children", "/setup/families", "/fees"):
                        found = {"name": "the row you looked for", "region": "page", "kind": "link", "row": True, "href": g.nodes[home]["url"]}
                    notes.append("typed the name: the list now shows only that row, not opened yet" if c["region"] != "bar" else "typed in the search: it found nothing that fits")
                    trail.append({"from": at, "press": "search: " + name[:20], "to": at, "sure": got.get("sure"), "why": got.get("why")})
                    visited.append(at)
                continue
            to = place_of(c["href"], g.graph["routes"]) if c.get("href", "").startswith("/") else None
            to = to if to in g and "controls" in g.nodes[to] else None
            to = to or next((b for _, b, d in g.out_edges(at, data=True) if d["name"] == name and d["region"] == c["region"]), None) or next((b for _, b, d in g.out_edges(at, data=True) if d["name"] == name), None)
            if to is None and c["row"] and c.get("type") == "checkbox":  # any row's box brings up the same buttons
                to = next((b for _, b, d in g.out_edges(at, data=True) if d.get("tick")), None)
            if to is None and c["region"] in ("menu", "bar"):
                to = next((b for _, b, d in g.out_edges(g.graph["home"], data=True) if d["name"] == name), None)
            if to is None and c.get("href", "") and c["row"]:  # a row like the one the map opened
                like = re.sub(r"[0-9a-f-]{36}|\d+", "#", c["href"])
                to = next((b for _, b, d in g.out_edges(at, data=True) if d["row"] and d.get("like") == like), None)
            if to is None or to == at:  # another day, a filter, a fold: the same page, showing something else
                notes.append(f"pressed '{name[:40]}' on {g.nodes[at].get('title')}: the same page, now showing that")
                trail.append({"from": at, "press": name, "to": at, "sure": got.get("sure"), "why": got.get("why")})
                visited.append(at)
                continue
            back.append(at)
        trail.append({"from": at, "press": name, "to": to, "sure": got.get("sure"), "why": got.get("why")})
        notes.append(f"pressed '{name[:40]}' on {g.nodes[at].get('title')}, which opened {g.nodes[to].get('window') or g.nodes[to].get('title')}")
        at = to if "controls" in g.nodes.get(to, {}) else at
        visited.append(at)
    ok = there(g, job, at)
    s, n, r = len(visited), len(set(visited)), (best or 0) + 1
    lost = ((n / s - 1) ** 2 + (min(r / n, 1) - 1) ** 2) ** 0.5  # lostness, Smith 1996: 0 is a straight line, above 0.5 is lost
    first = trail[0].get("to") if trail else None
    k = reach(g, job, first)[0] if first in g and "controls" in g.nodes[first] else None
    return {"job": job["id"], "role": role, "ok": ok, "clicks": s - 1, "best": best, "direct": ok and s - 1 <= (best or 0) + 1 and not any(t["press"] == "back" for t in trail), "first_ok": k is not None and best is not None and k <= best, "lost": round(lost, 2), "sure": [t.get("sure") for t in trail], "trail": trail, "end": at}


def main() -> None:
    a = sys.argv
    folder, runs = pathlib.Path(a[1]), int(a[a.index("--runs") + 1]) if "--runs" in a else 3
    only = a[a.index("--ids") + 1].split(",") if "--ids" in a else None
    jobs = json.loads((pathlib.Path(__file__).parent / "jobs.json").read_text())
    out = pathlib.Path(a[a.index("--out") + 1])
    got = json.loads(out.read_text())["walks"] if "--resume" in a and out.exists() else []  # the day's free calls ran out: carry on
    done = collections.Counter((w["job"], w["role"]) for w in got)
    todo = []
    for role in ("founder", "coordinator", "educator"):
        f = folder / f"map-{role}-1440.json"
        if not f.exists():
            continue
        g = graph(json.loads(f.read_text()))
        for x, y, d in g.edges(data=True):
            d["like"] = re.sub(r"[0-9a-f-]{36}|\d+", "#", next((c["href"] for c in g.nodes[x].get("controls", []) if c["name"] == d["name"] and c.get("href")), ""))
        frame = [c for c in g.nodes[g.graph["home"]]["controls"] if c["region"] in ("menu", "bar")]
        for j in jobs:
            if role == "coordinator" and "founder" in j["who"] and "--each" not in a:  # the two leaders' consoles are nearly one: walked once
                continue
            if role in j["who"] and (not only or j["id"] in only):
                best, _ = reach(g, j, g.graph["home"])
                todo += [(g, role, j, best, frame)] * (runs - done[j["id"], role])
    with cf.ThreadPoolExecutor(int(os.environ.get("NAV_LANES", "6"))) as pool:
        for f in cf.as_completed([pool.submit(walk, *t) for t in todo]):
            got.append(f.result())
            out.write_text(json.dumps({"model": MODELS, "tokens": SPENT, "walks": got}, indent=1, ensure_ascii=False))
            if len(got) % 5 == 0:
                print(f"{len(got)} walked, {len(todo)} asked for now, busy {collections.Counter(BUSY).most_common(3)}", flush=True)
    out.write_text(json.dumps({"model": MODELS, "tokens": SPENT, "walks": got}, indent=1, ensure_ascii=False))
    n = len(got)
    print(f"{n} walks: arrived {sum(w['ok'] for w in got) / n:.0%}, first press right {sum(w['first_ok'] for w in got) / n:.0%}, straight there {sum(w['direct'] for w in got) / n:.0%}, lost {sum(w['lost'] > 0.5 for w in got) / n:.0%}; tokens {SPENT}, busy answers {len(BUSY)}")


if __name__ == "__main__":
    main()
