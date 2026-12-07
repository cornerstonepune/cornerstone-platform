-- ADR 0151 item 4: how many days ahead an uncovered instalment makes a family "Due in N days" (amber) on /fees.
-- A threshold is a row, never code. Add-only.
alter table fee_plan add column if not exists due_soon_days integer not null default 15
  check (due_soon_days between 1 and 90);
