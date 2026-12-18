# Handoff: Fees list says late money as one figure

- Live review 17-18 Dec: a row showed the Overdue chip, Balance ₹2,33,000 and Next due "₹2,20,000 · 18 days late": the oldest late instalment alone, read as a second late figure.
- Change: while a family is overdue, the Next due cell shows everything past its date (acc.overdue) and the days since the oldest late date ("since <date>"); otherwise the next instalment as before.
- Checked: 22 fee specs locally, 85 pass; u147 (payment with no number) and u167 (care claim) fail identically on origin/main locally (not this change; CI decides).
- Open: none.
