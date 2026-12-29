#!/usr/bin/env python3
"""One thing, one page (docs/ux/nav/README.md): for each thing in the school, can what is done to it be done from its own page? Read from
the maps crawl.mjs made, for whoever can do the most (a founder; for a lesson, its educator).
    python3 docs/ux/nav/things.py <dir with maps> [--json out.json]"""

import json
import pathlib
import re
import sys

FRAME = ("menu", "bar", "frame")
# a thing: who is asked, its own page (and the window that shows the same), a second page of the same thing, and what is done to it
THINGS = {
    "Family": ("founder", ["/setup/families/[id]"], ["/fees/[family]", "/fees?drawer=*"], {
        "See what they owe": r"balance|to come|overdue|due", "Record a payment": r"Save payment|Record a? ?payment", "Send a receipt": r"^Email$|^WhatsApp \w+$|Send the receipt",
        "Remind about a late fee": r"^Remind|^Send a reminder", "Change a fee or add a charge": r"Add a charge|^Change$", "Undo a wrong payment": r"^Fix$|^Reverse$",
        "Answer their question": r"^Reply|^Answer", "WhatsApp a parent": r"^Call|^WhatsApp|^Message$", "Send the sign-in link": r"^Sign-in link$", "Raise a ticket": r"^Raise a ticket$",
        "Book daycare": r"[Dd]aycare booking|Book daycare", "Correct a name or class": r"^Correct$"}),
    "Child": ("founder", ["/growth/[id]"], [], {
        "See skills in a subject": r"Addition|Learning|Skills", "See past papers": r"^Papers", "Add a note": r"Add a note", "See attendance": r"^Present|Attendance",
        "Open the parent report": r"^Reports?", "Change class": r"Edit grade and class", "Give a practice sheet": r"Home assessment|Next checks",
        "Allergy and emergency contact": r"^Care|llerg|mergency", "Reach the parents": r"^Parents|^Mother|^Father|^Call|^WhatsApp", "See fees owed": r"^Fees|and fees$"}),
    "Class": ("founder", ["/children/[class]", "/children/[class]?view=*"], ["/across?open=class:*"], {
        "See its children": r"^Skills of", "Write a note about a child": r"^Write a note", "See skills across the class": r"By skill|By topic|Matrix", "See attendance": r"ttendance|egister", "See its timetable": r"imetable",
        "See its test results": r"apers|results|Check|^Tests", "Message its parents": r"otice|Message|parents$", "See who teaches it": r"ducator|teacher"}),
    "Staff member": ("founder", ["/setup/staff?open=person:*"], [], {
        "Change role or class": r"^Role|Classes and roles|Roles", "Reach them": r"^Message|^Call|^Chat", "See their leave": r"[Ll]eave", "Start a 1:1": r"1:1",
        "Give them a job": r"job|task", "See what they teach": r"imetable|[Ll]essons", "See their pay": r"[Ss]alary|[Pp]ay$"}),
    "Test": ("coordinator", ["/children/assessments/[key]", "/children/assessments?open=assessment:*"], [], {
        "Print it": r"^Print", "Upload answer sheets": r"^Upload", "Check answers": r"^Check", "See class results": r"^Results|Class report|See results", "Sign the notes to parents": r"[Nn]otes? to parents|[Ss]ign"}),
    "Lesson": ("educator", ["/period/[id]", "/my-day?open=lesson:*"], ["/timetable?open=*"], {
        "Read the plan": r"^Activity|Open full page", "Say how it went": r"Went well|^Record", "Mark the children": r"Mark the rest|Type the marks|Not marked", "See materials": r"^Materials"}),
}


def seen(places: dict, pages: list[str], rx: str) -> bool:
    for p, r in places.items():
        if not any(p == h or p.startswith((h + "&", h + "?tab", h + "?topic")) for h in pages):
            continue
        for c in [*r["controls"], *[c for o in r["opens"] for c in o.get("controls") or []], *[o for o in r["opens"]]]:
            if c.get("region") not in FRAME and re.search(rx, c["name"]):
                return True
    return False


def things(folder: pathlib.Path) -> dict:
    out: dict = {}
    for thing, (role, own, second, verbs) in THINGS.items():
        f = folder / f"map-{role}-1440.json"
        places = json.loads(f.read_text())["places"] if f.exists() else {}
        out[thing] = {"role": role, "does": {v: "own" if seen(places, own, rx) else "second" if seen(places, second, rx) else "none" for v, rx in verbs.items()}}
    return out


def main() -> None:
    got = things(pathlib.Path(sys.argv[1]))
    n = [w for t in got.values() for w in t["does"].values()]
    for t, d in got.items():
        print(f"{t} ({d['role']}): " + ", ".join(f"{v}{'' if w == 'own' else ' [' + ('on a second page' if w == 'second' else 'not there') + ']'}" for v, w in d["does"].items()))
    print(f"own page: {n.count('own')} of {len(n)} ({n.count('own') / len(n):.0%}); second page {n.count('second')}; not there {n.count('none')}")
    if "--json" in sys.argv:
        pathlib.Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps(got, indent=1))


if __name__ == "__main__":
    main()
