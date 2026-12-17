-- ADR 0248 item 7 (Nimish, 17 Dec 2026 09:21 IST: "make 31st a due date in that case"): a club month is due on the last day of
-- the month before, as daycare is (ADR 0173), not on the booking window's close (25th). A family with both now pays once.
-- club_charge as in 20270307100000_club_places.sql, with only the due date changed.
create or replace function club_charge(p_tenant uuid, p_month date, p_place uuid, p_actor text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  win jsonb; closes date; plan uuid; pl record; made integer := 0;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a charge says who made it' using hint = 'club_no_actor';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'a club month is a calendar month, named by its 1st' using hint = 'club_bad_month';
  end if;
  select value into win from config where tenant_id = p_tenant and key = 'care.booking_window';
  if win is null then
    raise exception 'the school has no booking window set (config care.booking_window)' using hint = 'club_no_window';
  end if;
  closes := p_month - 1; -- due on the last day of the month before (ADR 0248 item 7)
  select id into plan from fee_plan where tenant_id = p_tenant and p_month between starts_on and ends_on
  order by starts_on desc limit 1;
  if plan is null then
    raise exception 'no fee plan covers %: the office adds the school year first', to_char(p_month, 'FMMonth YYYY')
      using hint = 'club_no_plan';
  end if;

  for pl in
    select p.id, p.child_id, fc.family_id, k.name, k.monthly_fee
    from club_place p
    join club k on k.id = p.club_id
    join family_child fc on fc.child_id = p.child_id and fc.tenant_id = p.tenant_id
    join child ch on ch.id = p.child_id and ch.active
    where p.tenant_id = p_tenant and (p_place is null or p.id = p_place)
      and p.from_month <= p_month and (p.to_month is null or p.to_month >= p_month)
      and k.active and k.monthly_fee > 0
    order by p.id
    for update of p
  loop
    continue when exists (
      select 1 from fee_charge c
      where c.club_place_id = pl.id and c.service_month = p_month and c.kind = 'service'
        and not exists (select 1 from fee_charge x where x.reverses = c.id));
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, recorded_by,
                            club_place_id, service_month)
    values (p_tenant, plan, pl.family_id, pl.child_id, 'service', 'after_school',
            pl.name || ', ' || to_char(p_month, 'FMMonth YYYY'), pl.monthly_fee, closes, p_actor, pl.id, p_month);
    made := made + 1;
  end loop;
  return made;
end $$;
revoke execute on function club_charge(uuid, date, uuid, text) from public;

-- The club lines already charged for a month still to come, due on another day: each is moved by its reversal and the same
-- line again, due on the last day of the month before (fee_charge is append-only). A paid line is moved too: payments are
-- the family's, not a line's, so nothing paid is lost. Nothing moves for a month that has started.
do $$
declare c record;
begin
  for c in
    select f.* from fee_charge f
    join tenant t on t.id = f.tenant_id
    where f.kind = 'service' and f.service = 'after_school' and f.club_place_id is not null
      and f.service_month > internal.school_day(f.tenant_id, now())
      and f.due_on <> f.service_month - 1
      and not exists (select 1 from fee_charge x where x.reverses = f.id)
    order by f.created_at, f.id
  loop
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note,
                            recorded_by, club_place_id, service_month)
    values (c.tenant_id, c.plan_id, c.family_id, c.child_id, 'reversal', 'Reversal: ' || c.label, -c.amount, c.due_on, c.id,
            'Club due date moved to the last day of the month before', 'migration 20270501100000', c.club_place_id, c.service_month);
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, recorded_by,
                            club_place_id, service_month)
    values (c.tenant_id, c.plan_id, c.family_id, c.child_id, 'service', 'after_school', c.label, c.amount, c.service_month - 1,
            'migration 20270501100000', c.club_place_id, c.service_month);
  end loop;
end $$;
