# Handoff: message templates (ADR 0258)

State 18 Dec 2026: store (`config` rows `message.*`, seed_once), engine `core/templates.py`, web `lib/templates.ts` +
`lib/template-words.ts`, page `/notices/templates` (founders edit, others read, live preview). On templates: fee receipt email
(+ its preview), receipt WhatsApp, fee reminder WhatsApp. Tests: engine `test_message_templates.py`, web `u258`.

Next: the parent sign-in reply (desk/router.py), ticket late email and phone alerts (desk/escalate.py, desk/alerts.py), staff invite and
reset emails (lib/password-actions.ts). Each: a seed row with today's words, the sender reads `templates.get`, a test that the seeded
words equal the old ones.
Traps: a client component must import `lib/template-words.ts`, never `lib/templates.ts` (it pulls in the database driver); "carries"
in a seed description trips test_school_words.
