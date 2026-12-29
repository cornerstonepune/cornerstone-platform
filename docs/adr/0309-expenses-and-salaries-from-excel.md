# ADR 0309: Expenses and salaries come in from an Excel file, checked by the save itself

Status: accepted (Nimish, 29 Dec 2026: "I'll just at least upload Excels", for the school's expenses and salaries from January)
Goal: none, proved by apps/web/tests/u298-finance-upload.spec.ts

## Context
- Bills and salaries could only be typed one at a time. The founders keep them in their own sheets, with their own headings.

## Decision
1. Bills and rent, and Salaries and pay, each take an .xlsx or .csv. Columns are found by their headings, in any order, under a title or two; the first sheet
   that has the needed ones is read. A day may be Excel's own or typed, the day before the month.
2. A row is saved through the same database doors as one typed by hand, so the same rules refuse it in the same words. The check is the save, undone: what it
   says is what the save will do, repeats inside the file included. A save writes all the rows shown as ready, or none.
3. A word the console does not know ("Diesel", a name not on the staff list) is asked once for all its rows. It is never guessed and never dropped.
4. The template for salaries comes filled with everyone's name. No file is kept, and nothing in it is logged.

## Consequences
- The reader is about 60 lines beside our own Excel writer (`lib/xlsx.ts`), so no library comes in. It reads values, not looks or macros.
- 300 rows a file. A repeat is found by vendor and bill number; with no number, by vendor, kind, month and amount.
- An answer about a word is for that file only. If the same words come back every month, they should be kept.
