# 0172 — The office sees a parent's page as the parent sees it, read-only

Date: 2026-12-08
Goal: none yet — a scoreboard line is added when the parent pilot starts (the office checks a family's page before sending its link).
Status: ACCEPTED (Nimish, 2026-12-08, card "See as parent button")
Builds on ADR 0147 (the parent's session, items 2 and 14) and ADR 0164 (sign-in links). Changes neither.

## Context
On 8 Dec the daycare, pay and clubs pages went live, but no parent has signed in, so the office (and Nimish) could not
see what a parent sees. A parent can only sign in through a WhatsApp link, which the bot does not send yet. Nimish chose
a read-only "See as parent" button for office staff over a live test family (which would put test charges in the fee
totals) or screenshots alone.

## Decision
1. **Who:** staff for whom `namesMayShow()` is true (the office, the 'everything' group). Nobody else sees the button,
   and nobody else's view cookie opens a page.
2. **Where:** `/setup/families/[id]`, Parents table: a "See as parent" button for each parent with a phone. A parent
   without a phone cannot sign in, so there is nothing to see.
3. **The cookie:** `cs_parent_view`, value `${base64url("<parent id>:<staff email>")}.${expiry ms}.${mac}`, mac = hex
   HMAC-SHA256 under AUTH_SECRET of `"view|" + body` (its own purpose, so neither a `cs_staff` nor a `cs_parent` value
   passes as one, nor one of these as them). httpOnly, sameSite lax, path "/", secure in production, ONE HOUR.
4. **Opening a parent page in view mode** needs all of: a good view cookie; `currentStaff()` is the cookie's email;
   `namesMayShow()`; `pii.parent_by_phone(tenant, phone)` still gives that parent back. Anything else: the page behaves
   as today (the parent's own cookie, or `/login/parent`).
5. **Nothing is written in view mode.** Pages call `parentPage()`; actions keep `requireParent()`, which now sends the
   browser to `/parent` whenever a good view cookie is present, so a viewer never acts as the parent, even a member of
   staff who is also signed in as a parent. On the page every form sits inside `<fieldset disabled>`, so no button but
   "Stop seeing as parent" can be pressed.
6. **It says so:** every parent page in view mode opens with a Notice "You are seeing <first name>'s page as they see
   it. Nothing here can be changed." and a "Stop seeing as parent" button: a plain form POST to the staff-only route
   `/setup/families/stop-viewing` (deletes the cookie, back to Families). A route, not a server action, so the cookie
   is gone before the browser's next page loads.
7. **No migration, no engine change.** Reads go through the same functions the parent's own page uses. Logging each
   view in `access_log` needs a grant the website does not have: a follow-up, not this decision. Known gap: the
   parent's read functions (`pii.parent_children`, `pii.parent_care`, `pii.parent_clubs`) log their reads as
   `parent <id>`, so a view today is recorded as the parent reading. The follow-up records the member of staff instead.

## Consequences
- The office can check any family's daycare, pay, clubs and fees page on live before a pilot link is sent.
- The proxy now lets `/parent…` through with a good view cookie plus a good staff cookie (signatures only); the page
  still checks everything in item 4.
