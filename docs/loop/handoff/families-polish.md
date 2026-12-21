# Families list and family page polish (21 Dec 2026)

Nimish's review of live (screenshots, 21 Dec): small gaps on Families and the family page.

## Done
- Family page (/setup/families/<id>, and the window over Families) now has the tabs the console-by-role map drew (ADR 0266, B4):
  Family (children + parents) · Fees (each charged year: bill, paid with its bar, left, late) · Onboarding (the form per child with
  Send/Resend, this month's daycare and clubs) · Messages (parent questions waiting, what the school sent). `?tab=` opens a tab.
  Parents stay on the first tab: specs u146/u172/u175 find them without choosing a tab.
- "See as parent" read as "Set as parent": the button now says "See <first>'s app", with a title saying it is read only.
  Its accessible name still starts "See as parent <first>" (u172 pins it).
- Families fee cell: "₹44,500 of ₹78,000" (paid of the year's bill) over the bar, then late / to come; a one-line legend under
  "All families" explains the bar colours. Fee columns 8.5 -> 10rem, Class now 7 -> 8rem (the "Daycare only" chip ran into Next year).
- Onboarding cell: "0 of 5 filled" and a worded Resend/Send, not "0/5" and a bare arrow.
- A child whose programme this year is daycare with no grade is daycare only (was: only the file's exception list said so), and
  a child booked for daycare next year shows Daycare, not a "set" warning. Next year's warning chip says "not set".

## Checked
Locally (PG16 fresh copy): u145, u146, u172, u175, u229, u252, u248, u187 and holdouts u145/u146/u172 pass. u229 #2 failed once in a
parallel run and passed alone (the parent form flow, untouched here).

## Open
- Live data: one parent's last name is "parent)" (from an admissions note in brackets; admissions PR 157 strips these for new admits).
  Fix needs Nimish's OK.
