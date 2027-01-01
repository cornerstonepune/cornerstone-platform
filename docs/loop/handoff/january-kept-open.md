# January's daycare and clubs kept open until 5 January

Nimish, 1 Jan 2027: "dont close the bookings just yet, extend the date till 5th january for now".

- A month could never be booked by a parent once it had begun. Config `care.late_close` names a month and its own last day, `{"2027-01": "2027-01-05"}`. Any other month closes as `care.booking_window` says. To move a day, change the row: no deploy.
- `internal.care_closes(tenant, month)` is the one place that says when a month closes. `care_book`, `club_place_set`, `pii.parent_care`, `pii.parent_care_status` and `pii.parent_clubs` ask it.
- A parent who books a month that has begun owes it the day they book, so it is not overdue at once and takes no late fee. An earlier booking that is changed keeps its earlier due day. The office's bookings are as before.
- The parent's Home offers this month beside next month while it is open. The clubs page joins from the open month first, so February's clubs are joined from 6 January.
- The WhatsApp message on Tell parents names the month's own last day.

Checked: `test_care_late_close.py`, `u336`, and the other daycare, clubs and Home tests.

Blocked: nothing. No ADR: this branch may not add one (`docs/adr` is for `plan/` branches); the decision is in the migration's head and here.
