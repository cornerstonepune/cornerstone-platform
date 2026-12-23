#!/usr/bin/env python3
"""The proposed arrangement, tried on the map before anyone builds it (docs/ux/nav/README.md): takes the maps crawl.mjs made of the real
console, moves the doors the way the proposal says, and writes maps score.py and walkers.py read like any other. No page is invented:
every new door leads to a place that exists today, or opens a window whose buttons exist today on another page.
    python3 docs/ux/nav/remap.py <dir with maps> <dir to write>"""

import copy
import json
import pathlib
import re
import sys

LEAD = ("founder", "coordinator")


def door(name: str, href: str | None = None, region: str = "page", kind: str | None = None, row: bool = False) -> dict:
    return {"i": 0, "tag": "a" if href else "button", "name": name, "region": region, "kind": kind or ("link" if href else "button"), "row": row, "y": 80, "h": 40, **({"href": href} if href else {})}


def remap(m: dict) -> dict:
    m = copy.deepcopy(m)
    P, role, home = m["places"], m["role"], m["home"]
    money, lead = role == "founder", role in LEAD
    url = {p: r["url"] for p, r in P.items() if r.get("url")}

    def add(where: str, *doors: dict) -> None:
        for p, r in P.items():
            if re.fullmatch(where, p) and not r.get("error"):
                r["controls"] += [d for d in copy.deepcopy(doors) if d.get("href", "x") and not any(c["name"] == d["name"] and c["region"] == d["region"] for c in r["controls"])]

    def opens(where: str, name: str, window: str, doors: list[dict], region: str = "page") -> None:
        for p, r in P.items():
            if re.fullmatch(where, p) and not r.get("error"):
                r["controls"].append(door(name, region=region))
                r["opens"].append({"name": name, "kind": "button", "region": region, "row": False, "i": 0, "y": 80, "window": window, "words": 60, "controls": copy.deepcopy(doors)})

    def at(place: str) -> str | None:  # a real address of a place, when this person can open it at all
        return url.get(place) if not P.get(place, {}).get("error") and not (P.get(place, {}).get("landed") or "").startswith("/refused") else None

    every = r".*"

    def form(route: str, title: str) -> str:  # a form that opens in a window today, reached from the New button
        m["routes"].append(route)
        P[route] = {"url": route, "landed": route, "title": title, "window": title, "words": 40, "firstWords": 40, "tall": 1, "heads": [title], "text": title, "opens": [], "controls": [door("Save", region="window")]}
        return route

    # 1 the menu names the things of the school: Fees becomes Money (all of it), and Staff gets a line of its own
    for r in P.values():
        for c in r["controls"]:
            if c["region"] == "menu" and c["name"] == "Fees":
                c["name"] = "Money"
    people = at("/setup/staff") or at("/staff/leave")
    if people:
        add(every, door("Staff", people, "menu"))

    # 2 one New button on every page: the jobs people start most, for this person
    new = [door("Note about a child", form("/new/note", "Note about a child"), "window"), door("Leave for me", at("/staff/leave"), "window"), door("Expense claim", at("/money/new"), "window"), door("Message to a colleague", at("/work/chat"), "window")]
    if money:
        new.insert(0, door("Payment from a parent", "/fees?drawer=new", "window"))
    if lead:
        new += [door("Notice to parents", at("/notices"), "window"), door("Job for a colleague", form("/new/job", "Job for a colleague"), "window")]
    new += [door("Answer sheets to upload", at("/children/assessments/upload"), "window"), door("Assessment", at("/children/assessments?make=sheet"), "window")]
    opens(re.escape(home), "New", "New", [d for d in new if d.get("href") or d["kind"] == "button"], region="bar")

    # 3 Money: every page about money is a tab of it, and a finance page is no longer under School setup
    tabs = [("Fees", "/fees"), ("Daycare and clubs", "/fees/care?show=bookings"), ("Bank", "/fees/bank"), ("Claims", "/money/approve"), ("Salaries", "/setup/finance/pay"), ("Profit", "/setup/finance/profit")]
    if money:
        for p, r in P.items():
            if re.match(r"/(fees|money|setup/finance)\b", p):
                r["controls"] = [c for c in r["controls"] if c["region"] != "tabs" or c["name"] not in ("Fee list", "Bank tally", "Daycare and clubs")]
        add(r"/(fees|money/approve|setup/finance)[^?]*", *[door(n, at(p) or (p if p.startswith("/fees") else None), "tabs") for n, p in tabs if at(p) or p.startswith("/fees")])

    # 4 Staff: people, leave and cover, one-to-ones, roles; a person's window can do what is done with a person
    st = [("People", "/setup/staff"), ("Leave and cover", "/staff/leave"), ("1:1s", "/staff/one-to-one"), ("Roles", "/setup/roles")]
    add(r"/(setup/staff|staff/leave|staff/one-to-one|setup/roles)", *[door(n, at(p), "tabs") for n, p in st if at(p)])
    who = [("Message", "/work/chat"), ("Leave", "/staff/leave"), ("Start a 1:1", "/staff/one-to-one/new?with=*"), ("Lessons this week", "/timetable")] + ([("Pay", "/setup/finance/pay")] if money else [])
    add(r"/setup/staff\?open=person:\*", *[door(n, at(p), "panel") for n, p in who if at(p)], door("Give a job", "/new/job", "panel"))

    # 5 a family: its money and its messages are done on its own page
    fam = r"/setup/families(/\[id\]|\?open=family:\*)"
    if money:
        opens(fam, "Record a payment", "Record a payment", [door("Save payment", region="window")])
        add(fam + r"([?&]tab=fees)?", door("Remind", region="page", row=True), door("Add a charge", region="page"), door("Change", row=True), door("Fix", row=True))
        for p, r in P.items():
            if re.fullmatch(fam, p):
                for o in r["opens"]:
                    if o["name"].startswith("Fees"):
                        o.setdefault("controls", []).extend([door("Email", row=True), door("WhatsApp Kavita", row=True)])
    add(fam, door("WhatsApp Kavita", row=True))
    for p, r in P.items():
        if re.fullmatch(fam, p):
            for o in r["opens"]:
                if o["name"].startswith("Messages"):
                    o.setdefault("controls", []).append(door("Answer", row=True))

    # 6 a child: one page. The list opens it, and it holds the skills by subject, papers, notes, attendance, care and the parents
    child = at("/growth/[id]")
    if child:
        for p, r in P.items():
            for group in [r["controls"], *[o.get("controls") or [] for o in r["opens"]]]:
                for c in group:
                    if re.match(r"/children/[^/?]+/\d+", c.get("href") or ""):
                        c["href"] = child
        add(r"/children(\?cls=\*)?", door("Dhruv: open the child", child, row=True))
        papers = at("/growth/[id]?tab=papers") or at("/growth/[id]?tab=skills")
        add(r"/growth/\[id\]", door("Skills in maths", papers, "tabs"), door("Parents: call or WhatsApp", at("/setup/families/[id]"), "page"))
        opens(r"/growth/\[id\]", "Care and emergency", "Care", [door("Allergies", region="tabs"), door("Emergency contact", region="tabs")], region="tabs")
        if money:
            add(r"/growth/\[id\]", door("Fees", at("/fees/[family]"), "page"))

    # 7 a class: its attendance, timetable, tests and parents are one press from it
    add(r"/children/\[class\]", door("Attendance", at("/attendance"), "tabs"), door("Timetable", at("/timetable"), "tabs"), door("Tests", at("/children/assessments"), "tabs"), door("Message the parents", at("/notices")), door("Class teacher", at("/setup/staff")))

    # 7b one row of filters: a chip for every grade or class becomes one Class box, and what the browser or the menu already does goes
    chip = re.compile(r"(Every (class|grade)|PG|Nursery|K1|K2|Grade \d)( [\d,]+)?$")
    for r in P.values():
        mine = [c for c in r["controls"] if c["region"] == "page" and not c["row"]]
        if sum(bool(chip.match(c["name"])) for c in mine) > 4:
            r["controls"] = [c for c in r["controls"] if c["row"] or not chip.match(c["name"])] + [door("Class: every class", kind="field")]
        r["controls"] = [c for c in r["controls"] if c["name"] not in ("Back", "Forward")]

    # 8 a test: the notes it sends home are signed from it. 9 documents are in the Help line, where people looked
    add(r"/children/assessments(/\[key\]|\?open=assessment:\*).*", door("Notes to parents", at("/children/assessments/parent-notes"), "tabs"))
    add(r"/period/\[id\]|/my-day\?open=lesson:\*", door("Move to another day", at("/timetable")))
    add(r"/guide", door("School documents and policies", at("/setup/documents"), "tabs"))
    for r in P.values():
        for c in r["controls"]:
            if c["region"] == "menu" and c["name"] == "Help":
                c["name"] = "Help and documents"
    return m


def main() -> None:
    src, dst = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    dst.mkdir(parents=True, exist_ok=True)
    for f in sorted(src.glob("map-*.json")):
        (dst / f.name).write_text(json.dumps(remap(json.loads(f.read_text())), ensure_ascii=False))
        print("wrote", dst / f.name)


if __name__ == "__main__":
    main()
