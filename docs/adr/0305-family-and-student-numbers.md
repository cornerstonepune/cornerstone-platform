# ADR 0305: Every family and every student has a permanent number

Status: accepted (Nimish, 29 Dec 2026: "Are we very sure that we are able to record everything against a unique identifier?")
Goal: none, proved by packages/engine/tests/test_family_numbers.py, apps/web/tests/u154-fee-upload.spec.ts and u282-finance-books.spec.ts

## Context
- Every record already hangs on a family's or child's own id, but nobody can read that id out. What people see is a name, and names repeat: a payments
  file naming one of two families with the same surname has to stop and ask.
- The accountant's lists are by student, and a name there does not say which student.

## Decision
1. `family.no` and `child.no` are given by the database when the row is made. They are never typed, changed or given twice.
2. They are shown as F12 and S145: on the family's page, in the fee register's file, and beside each family in Where families stand.
3. The payments file takes a family's number in its family column; a number names one family, so it never has to be picked.

## Consequences
- This is the console's number, not the government's or the school register's (a General Register number, say). Those are facts about a child and would be
  their own field.
- Numbers have gaps. A gap means nothing.
- A roll number is a place in a class for a year and stays what it is.
