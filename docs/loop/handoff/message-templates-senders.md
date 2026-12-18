# Handoff: message templates, second batch (ADR 0258)

State 18 Dec 2026: four more senders read the school's template (`config` row `message.<key>`, seed_once, today's words):
- `sign_in_link.whatsapp`: the family-page link a known parent gets on first writing to the school number (desk/router.py).
- `ticket_late.email`: the staff email when a parent ticket is past its deadline (desk/escalate.py).
- `staff_first_password.email`, `staff_reset_password.email`: staff password links (apps/web/lib/password-actions.ts; falls
  back to today's words while the row is missing, so a reset never stops).
Tests: engine `test_message_templates_senders.py` (seeded words = the old words; an edit is used; every seed sample fills its
template).

Not on templates, on purpose: the phone alert (desk/alerts.py) is two generated lines ("Level 4 parent ticket late 20 min",
"Grievance · K2 F"), no prose to edit. The three n8n emails live in n8n, outside the console (see
/mnt/project-files/message-templates/senders-today.md); one goes to a personal Gmail.
