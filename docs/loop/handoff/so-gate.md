# Handoff: SO-gate and SO-staff-in plans (gate QR check-in, staff check-in)

Date: 2026-12-08. Plan only: two drawings and two ADRs. Nothing changes for people until the pages are built.

## Done
- design/wireframes/SO-gate.html (parent pass, signed-out case, collectors, guard drop-off, pickup (separable), office day view,
  register line, bus placeholder, no-internet refusal). ADR 0172.
- design/wireframes/SO-staff-in.html (educator one-tap check-in on school Wi-Fi, location fallback, refusal; office
  day view; settings). ADR 0173.
- Nimish 8 Dec (card): photos of children and collectors are held privately (ADR 0172 item 8).
- Nimish 8 Dec: the Wi-Fi equipment question is later; one-tap check-in goes ahead.

## Next (after `loop approve SO-gate` / `loop approve SO-staff-in`, and answers to the ADRs' open questions)
1. Migration + hidden tests: gate_pass, gate_event (append-only), pii.gate_collector, photo ids; staff_presence
   (append-only) and check-in settings. Raise supabase/table-budget.json.
2. Engine: rotating code (30 s windows, current + previous accepted), scan check, gate and staff-in doors.
3. Web: parent Gate pass card + Who can collect; /gate (school Android phone, role gate, JS QR library fallback for
   Safari); /children/gate; My day check-in card; /people/staff-in; the register's gate line.

## Blocked
- ADR 0172 open questions 1-5 and ADR 0173 open questions 2-4.
