-- ADR 0280 (Nimish, 22 Dec 2026: "January onwards - Daycare and Clubs/Classes will only happen at the Neev campus").
--
--   * config `care.campus` {"campus_id", "from"}: the one campus daycare runs at, for months from `from` on. A school with no such row
--     books at any campus, as before.
--   * a daycare version for such a month is written at that campus whoever writes it (the parent's page, the office's desk, the
--     carry on the 26th), by one trigger, so no door can put a child at the other campus.
--   * on a school that already holds January 2027 bookings: the row is set to Neev, its clubs move to Neev, and each standing January
--     booking at another campus gets a new version at Neev: same days, same fee, same due date (care_booking is append-only).
--   * config `care.invite`: the WhatsApp message the office sends with a family's sign-in link.
-- Written to run twice.

create or replace function internal.care_campus(p_tenant uuid, p_month date) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select (value ->> 'campus_id')::uuid from config
  where tenant_id = p_tenant and key = 'care.campus' and (value ->> 'from')::date <= p_month
$$;
revoke all on function internal.care_campus(uuid, date) from public;

create or replace function internal.care_booking_campus() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.campus_id := coalesce(internal.care_campus(new.tenant_id, new.month), new.campus_id);
  return new;
end $$;
revoke all on function internal.care_booking_campus() from public;
drop trigger if exists care_booking_one_campus on care_booking;
create trigger care_booking_one_campus before insert on care_booking
  for each row execute function internal.care_booking_campus();

insert into config (tenant_id, key, value, description)
select c.tenant_id, 'care.campus', jsonb_build_object('campus_id', c.id, 'from', '2027-01-01'),
       'Daycare and clubs (ADR 0280): the one campus they run at, for months from `from` on. Without this row a parent picks the campus.'
from campus c
where c.name = 'Neev' and exists (select 1 from care_booking b where b.tenant_id = c.tenant_id and b.month >= '2027-01-01')
on conflict (tenant_id, key) do nothing;

insert into config (tenant_id, key, value, description)
select t.id, 'care.invite', v.value, v.description
from tenant t cross join (values (
  jsonb_build_object(
    'waiting', E'Hello {parent},\n\n*{month} daycare and clubs*\nPlease confirm by *{closes}*.\n\nYour page already shows what *{waiting}* had in {last}. *Nothing is booked or charged until you confirm.*\n\n*HOW TO BOOK*\n\n1. Open your family''s page:\n{link}\n\n2. *Daycare:* tap *Book {month}*. Check the days and hours and change what you need, then press *Book {month}*.\n\n3. *Clubs:* tap *Clubs*, then press *Join* for each club you want.\n\n4. *Pay by {due}.* Tap *Fees* to see your total and how to pay.\n\nNot needed in {month}? You don''t have to do anything.\n\n*PLEASE NOTE*\n\n{campus}• The page adds up the fee for you.\n• You can change your booking till *{closes}*.\n\n*NEED HELP?*\n\n• *Something not right?* Tap *Report a problem* at the bottom of the daycare or clubs page. It goes straight to the school office, and the reply comes in *Messages* on your page.\n• *Link not opening?* Reply to this message and we will send a new one. The link is only for you, opens once and lasts 48 hours.\n\nCornerstone School',
    'new', E'Hello {parent},\n\n*{month} daycare and clubs*\nBooking is open till *{closes}*.\n\nIf *{kids}* will need daycare or a club in {month}, please book on your family''s page. If not, you don''t have to do anything.\n\n*HOW TO BOOK*\n\n1. Open your family''s page:\n{link}\n\n2. *Daycare:* tap *Book {month}*. Pick the days and hours, then press *Book {month}*.\n\n3. *Clubs:* tap *Clubs*, then press *Join* for each club you want.\n\n4. *Pay by {due}.* Tap *Fees* to see your total and how to pay.\n\n*PLEASE NOTE*\n\n{campus}• The page adds up the fee for you.\n• You can change your booking till *{closes}*.\n\n*NEED HELP?*\n\n• *Something not right?* Tap *Report a problem* at the bottom of the daycare or clubs page. It goes straight to the school office, and the reply comes in *Messages* on your page.\n• *Link not opening?* Reply to this message and we will send a new one. The link is only for you, opens once and lasts 48 hours.\n\nCornerstone School',
    'campus', E'• From {from}, daycare and all clubs will be *only at our {name} campus*.\n'),
  'The WhatsApp message with a family''s sign-in link (ADR 0280): `waiting` for a family whose child had daycare or a club last month and has not booked yet, `new` for the rest, `campus` the line said while care.campus is set.')
) v (value, description)
on conflict (tenant_id, key) do nothing;

update club k set campus_id = (g.value ->> 'campus_id')::uuid, updated_at = now()
from config g
where g.tenant_id = k.tenant_id and g.key = 'care.campus' and k.campus_id <> (g.value ->> 'campus_id')::uuid
  and not exists (select 1 from club o where o.tenant_id = k.tenant_id and o.name = k.name and o.campus_id = (g.value ->> 'campus_id')::uuid);

do $$
declare b record; moved integer := 0;
begin
  for b in
    select k.id, k.tenant_id, k.child_id, k.month, (g.value ->> 'campus_id')::uuid as campus
    from care_booking k
    join config g on g.tenant_id = k.tenant_id and g.key = 'care.campus' and (g.value ->> 'from')::date <= k.month
    join child c on c.id = k.child_id and c.active
    where k.status = 'booked' and k.campus_id <> (g.value ->> 'campus_id')::uuid
      and not exists (select 1 from care_booking n where n.supersedes = k.id)
    order by k.month, k.id
  loop
    perform care_book(b.tenant_id, b.child_id, b.campus, b.month,
      (select jsonb_agg(jsonb_build_object('weekday', s.weekday, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'from_on', s.from_on)
                        order by s.weekday, s.starts_at)
       from care_booking_slot s where s.booking_id = b.id), 'migration 20270604090000', true);
    moved := moved + 1;
  end loop;
  raise notice 'care.campus: % booking(s) moved', moved;
end $$;

select internal.apply_conventions();
