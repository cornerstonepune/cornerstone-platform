"""Every page, route and action checks who is asking (goals/p0-every-page-checks-who-asks.yaml).

The code review of 2026-09-30 found nine pages that relied on their layout alone for the staff check. Next 16's own
guide (node_modules/next/dist/docs/01-app/02-guides/authentication.md, "Layouts and auth checks"): a layout does not
re-render on navigation, and does not stop the rest of the route rendering into the RSC payload. So every page, route
handler and server action checks the session itself, and `proxy.ts` turns away a request with no good session cookie
before anything renders.
"""

import re

import pytest

from engine.core import db

WEB = db.REPO_ROOT / "apps" / "web"
APP = WEB / "app"
# `deciding(kind)` (lib/decides.ts, goals/f1c-who-decides-what.yaml) is a check because its first line is `requireStaff()`;
# a test below holds it to that
CHECKS = re.compile(r"\b(?:requireStaff|currentStaff|deciding)\(")
# A parent's pages (ADR 0147 item 16): everything under app/parent is a parent's, never a member of staff's, and checks
# the parent's own session (`requireParent`, lib/parent-session.ts). A staff check does not open a parent's page.
# A PAGE may ask `parentPage()` instead (ADR 0172): the parent's own session, or the office's read-only view; a test below
# holds it to falling back to the parent's session and turning a stranger away.
PARENT = "app/parent/"
PARENT_CHECKS = re.compile(r"\b(?:requireParent|parentPage)\(")
# The doors a person with no session must be able to open: signing in, and setting a password they have forgotten
# (goals/auth-email-password.yaml). Each of the last four is held by the link it is given instead of a session — a
# token only its owner's email carried, checked by `emailFor` — and a signed-in person must still be able to finish a
# reset, so none may send a session-holder away.
OPEN_PAGES = {"app/login/page.tsx"}
OPEN_ROUTES = {"app/login/link/route.ts"}
# open to anyone, and holds nothing: one value-less `select 1`, answered 200 or 503 with no other word (outage of 2026-12-07)
HEALTH_ROUTE = "app/health/route.ts"
# the engine's one door on the site (ADR 0300): no person's session, the engine's key instead, checked before anything is read
ENGINE_ROUTES = {"app/api/own-link/route.ts"}
OPEN_ACTIONS = {
    "lib/auth-actions.ts::signIn",
    "lib/auth-actions.ts::signOut",
    "lib/password-actions.ts::askForLink",
    "lib/password-actions.ts::setNewPassword",
}
# what makes a door that is open to anyone safe to open: the token its link carried
BY_LINK = re.compile(r"\bemailFor\(")
# A parent's doors with no session (ADR 0147 items 2 and 14): the page that shows one button, the route that takes the
# token off the address, the press that spends the link, and signing out (it only forgets the caller's own cookie).
# What holds them is the WhatsApp link, spent in one statement by `openWaLink` (lib/parent-session.ts).
PARENT_OPEN_PAGES = {"app/login/parent/page.tsx"}
# (and ADR 0298: a lasting link's address, which only moves its key into a cookie, and the yes or no a waiting phone asks)
PARENT_OPEN_ROUTES = {
    "app/login/parent/open/route.ts",
    "app/parent/[link]/route.ts",
    "app/login/parent/yes/route.ts",
}
PARENT_OPEN_ACTIONS = {
    "app/login/parent/actions.ts::openParentPage",
    # an old link's "Ask for a new link" (ADR 0297): files one ticket a day for the office, signs nobody in
    "app/login/parent/actions.ts::askForNewLink",
    # another phone asks to open a lasting link (ADR 0299): it writes the ask down and opens nothing
    "app/login/parent/actions.ts::askThisPhone",
    "app/parent/actions.ts::signOutParent",
}
BY_WA_LINK = re.compile(r"\bopenWaLink\(")
# The pay link page (ADR 0227): open to anyone holding the link, never a session; its parent is only the one the link's
# hash gives back (`pii.pay_link_parent`), and with none it shows the ended page.
PAY_LINK_PAGES = {"app/pay/[token]/page.tsx"}
BY_PAY_LINK = re.compile(r"\bpii\.pay_link_parent\(")

pytestmark = pytest.mark.skipif(not WEB.exists(), reason="the website is not beside the engine here")


def _rel(p):
    return str(p.relative_to(WEB))


def _checks(rel):
    """The check a file must make: a parent's page the parent's, every other the staff's."""
    return PARENT_CHECKS if rel.startswith(PARENT) else CHECKS


def _unchecked(name, open_ones):
    return [
        _rel(p)
        for p in sorted(APP.rglob(name))
        if _rel(p) not in open_ones and not _checks(_rel(p)).search(p.read_text())
    ]


def test_every_page_checks_who_is_asking():
    assert _unchecked("page.tsx", OPEN_PAGES | PARENT_OPEN_PAGES | PAY_LINK_PAGES) == []
    for page in sorted(
        PAY_LINK_PAGES
    ):  # open to anyone holding the link: its parent only through the link's hash
        if (WEB / page).exists():
            assert BY_PAY_LINK.search((WEB / page).read_text()), (
                f"{page} is open to anyone and checks no pay link"
            )


def test_every_route_checks_who_is_asking():
    assert _unchecked("route.ts", OPEN_ROUTES | PARENT_OPEN_ROUTES | ENGINE_ROUTES | {HEALTH_ROUTE}) == []


def test_the_engines_door_checks_its_key_before_anything_else():
    for route in sorted(ENGINE_ROUTES):
        src = (WEB / route).read_text()
        (body,) = re.findall(r"^export async function POST\(.*?\{\n(.*?)^\}", src, re.M | re.S)
        assert body.lstrip().startswith("if (!fromEngine(request)) return"), f"{route} answers before the key"
        assert "timingSafeEqual(" in src and "process.env.ENGINE_KEY" in src


def test_every_server_action_checks_who_is_asking():
    unchecked, seen = [], 0
    for p in sorted([*APP.rglob("*actions.ts"), *WEB.joinpath("lib").glob("*actions.ts")]):
        src = p.read_text()
        if not src.lstrip().startswith('"use server"'):
            continue
        for name, body in re.findall(r"^export async function (\w+)\((.*?)(?=^export |\Z)", src, re.M | re.S):
            seen += 1
            open_one = f"{_rel(p)}::{name}" in OPEN_ACTIONS | PARENT_OPEN_ACTIONS
            if not open_one and not _checks(_rel(p)).search(body):
                unchecked.append(f"{_rel(p)}::{name}")
    assert seen > 20, "found too few server actions; the search reads nothing"
    assert unchecked == []


def test_a_door_open_to_anyone_for_a_forgotten_password_is_held_by_its_link():
    """The password pages and actions open to a person with no session each read the link's token first: nothing in
    them is reached by a request that did not carry a live one (`askForLink` asks for a link and opens nothing)."""
    for page in sorted((OPEN_PAGES | OPEN_ROUTES) - {"app/login/page.tsx"}):
        assert BY_LINK.search((WEB / page).read_text()), f"{page} is open to anyone and checks no link"
    src = (WEB / "lib" / "password-actions.ts").read_text()
    (body,) = re.findall(r"^export async function setNewPassword\((.*?)(?=^export |\Z)", src, re.M | re.S)
    assert BY_LINK.search(body), "setNewPassword sets a password without checking the link"


def test_a_parents_door_open_to_anyone_is_held_by_the_whatsapp_link():
    """A parent's sign-in pages open nothing by themselves: only spending the WhatsApp link (`openWaLink`) starts a
    parent's session, and `requireParent` is what every parent's page asks (ADR 0147 items 2, 14, 16)."""
    doors = APP / "login" / "parent"
    if not doors.exists():
        pytest.skip("the parent's sign-in is not built here yet")
    assert any(BY_WA_LINK.search(f.read_text()) for f in sorted(doors.rglob("*.ts*"))), (
        "no door of the parent's sign-in spends the WhatsApp link"
    )
    session = (WEB / "lib" / "parent-session.ts").read_text()
    (body,) = re.findall(r"^export async function requireParent\(.*?\{\n(.*?)^\}", session, re.M | re.S)
    assert "currentParent(" in body and "redirect(" in body, "requireParent no longer turns a stranger away"
    pages = re.findall(r"^export async function parentPage\(.*?\{\n(.*?)^\}", session, re.M | re.S)
    if pages:
        (page,) = pages
        assert "viewingParent(" in page and "currentParent(" in page and "redirect(" in page, (
            "parentPage no longer falls back to the parent's own session and turns a stranger away"
        )


@pytest.mark.parametrize("file, name", [("decides.ts", "deciding")])
def test_a_check_built_on_requirestaff_checks_who_is_asking_before_anything_else(file, name):
    src = (WEB / "lib" / file).read_text()
    (body,) = re.findall(rf"^export async function {name}\(.*?\{{\n(.*?)^\}}", src, re.M | re.S)
    assert body.lstrip().startswith("const me = await requireStaff();"), (
        f"{name} no longer checks the session first"
    )


def test_a_proxy_turns_away_a_request_without_a_good_session_before_it_renders():
    proxy = WEB / "proxy.ts"
    assert proxy.exists(), "no proxy.ts: nothing checks a request before the route renders"
    src = proxy.read_text()
    assert re.search(r"^export (?:async )?function proxy\(", src, re.M)
    assert "sessionEmail(" in src, "the proxy does not verify the session cookie's signature"
    (matcher,) = re.findall(r'matcher:\s*\[\s*"([^"]+)"\s*\]', src)
    # everything but sign-in and Next's own static files goes through it
    assert matcher.startswith("/((?!") and "login" in matcher and "_next/static" in matcher
    assert "api" not in matcher.split(")")[0], "the API routes are left out of the proxy"


def test_the_health_door_asks_one_valueless_question_and_says_only_ok():
    """/health is open to anyone (proxy.ts lets that one path through), so it must reach nothing: no table, no value, no
    error text, no address. One `select 1`, then `{ ok: true }` or `{ ok: false }` with 503."""
    src = (WEB / HEALTH_ROUTE).read_text()
    queries = re.findall(r"sql`([^`]*)`", src)
    assert queries == ["select 1 as ok"], queries
    bodies = re.findall(r"Response\.json\((\{[^}]*\})", src)
    assert sorted(bodies) == ["{ ok: false }", "{ ok: true }"], bodies
    assert "rawSql" not in src
