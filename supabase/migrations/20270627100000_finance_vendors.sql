-- ADR 0313: one list of vendors. A bill named its vendor in words alone, so "Mseb" and "MSEB " were two in the accountant's file, and nothing held the tax numbers
-- (PAN, GSTIN) the accountant asks for. A vendor is made by its first bill, whichever way that bill comes in (typed, from an Excel, from the bank), and gets a
-- number for good; the founders add its tax numbers and what it is usually for.
--
-- ADDITIVE. The bills already here get their vendor. Written to run twice.

create table if not exists pii.finance_vendor (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenant (id) on delete cascade,
  no integer not null check (no > 0),
  name text not null check (btrim(name) <> '' and length(name) <= 120),
  name_key text not null generated always as (lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))) stored,
  pan text check (pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$'),
  usual_kind text check (btrim(usual_kind) <> ''),
  said_by uuid references staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, no),
  unique (tenant_id, name_key),
  unique (tenant_id, gstin),
  check (gstin is null or pan is not distinct from substr(gstin, 3, 10))
);
comment on table pii.finance_vendor is 'Whom the school pays: a number for good, shown as V7, the tax numbers and the usual head (ADR 0313)';
comment on column pii.finance_vendor.no is 'The vendor''s permanent number, shown as V7. Given by the database; never changed, never reused';

alter table pii.finance_bill add column if not exists vendor_id uuid references pii.finance_vendor (id);
create index if not exists finance_bill_vendor on pii.finance_bill (vendor_id);

-- a vendor's number and name are for good, and it is never deleted: bills name it
create or replace function internal.finance_vendor_kept() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select from tenant where id = old.tenant_id) then return old; end if;
    raise exception 'a vendor is never deleted: its bills name it';
  end if;
  if (new.id, new.tenant_id, new.no, new.name) is distinct from (old.id, old.tenant_id, old.no, old.name) then raise exception 'a vendor keeps its number and its name'; end if;
  return new;
end $$;
drop trigger if exists finance_vendor_kept on pii.finance_vendor;
create trigger finance_vendor_kept before update or delete on pii.finance_vendor for each row execute function internal.finance_vendor_kept();

-- a new bill finds its vendor by name, whatever its capitals and spaces, or makes it; the bill then carries the name as the list has it
create or replace function internal.finance_bill_vendor() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v pii.finance_vendor; v_name text := btrim(regexp_replace(new.vendor, '\s+', ' ', 'g'));
begin
  -- one at a time, so a number is given once and none is skipped (a file that is only checked gives its numbers back)
  perform pg_advisory_xact_lock(hashtextextended('finance_vendor:' || new.tenant_id, 0));
  select * into v from pii.finance_vendor where tenant_id = new.tenant_id and name_key = lower(v_name);
  if v.id is null then
    insert into pii.finance_vendor (tenant_id, no, name)
    select new.tenant_id, coalesce(max(x.no), 0) + 1, v_name from pii.finance_vendor x where x.tenant_id = new.tenant_id returning * into v;
  end if;
  new.vendor := v.name;
  new.vendor_id := v.id;
  return new;
end $$;
drop trigger if exists finance_bill_vendor on pii.finance_bill;
create trigger finance_bill_vendor before insert on pii.finance_bill for each row execute function internal.finance_bill_vendor();

-- the bills already here: their words stay, their vendor is named
insert into pii.finance_vendor (tenant_id, no, name)
select n.tenant_id, coalesce((select max(x.no) from pii.finance_vendor x where x.tenant_id = n.tenant_id), 0) + row_number() over (partition by n.tenant_id order by n.first_at, n.name), n.name
from (select b.tenant_id, (array_agg(btrim(regexp_replace(b.vendor, '\s+', ' ', 'g')) order by b.created_at, b.id))[1] as name, min(b.created_at) as first_at
      from pii.finance_bill b where b.vendor_id is null group by b.tenant_id, lower(btrim(regexp_replace(b.vendor, '\s+', ' ', 'g')))) n
where not exists (select from pii.finance_vendor x where x.tenant_id = n.tenant_id and x.name_key = lower(n.name));
alter table pii.finance_bill disable trigger finance_bill_kept;
update pii.finance_bill b set vendor_id = x.id from pii.finance_vendor x
where b.vendor_id is null and x.tenant_id = b.tenant_id and x.name_key = lower(btrim(regexp_replace(b.vendor, '\s+', ' ', 'g')));
alter table pii.finance_bill enable trigger finance_bill_kept;
alter table pii.finance_bill alter column vendor_id set not null;

-- ------------------------------------------------------------------ the founders' doors

-- every vendor, with what it billed this accounting year (April to March, by the bill's date) and the tax kept back from it
create or replace function public.finance_vendors_get() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tenant uuid := public.my_tenant(); v_today date; v_from date;
begin
  perform internal.finance_founder();
  v_today := internal.school_day(v_tenant, now());
  v_from := (date_trunc('year', v_today - interval '3 months') + interval '3 months')::date;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'no', v.no, 'name', v.name, 'pan', v.pan, 'gstin', v.gstin, 'usual_kind', v.usual_kind,
             'kind', coalesce(v.usual_kind, l.kind), 'business', l.business, 'bills', y.n, 'billed', y.total, 'tds', y.tds) order by v.name_key)
    from pii.finance_vendor v
    left join lateral (select b.kind, b.business from pii.finance_bill b where b.vendor_id = v.id and b.cancelled_at is null order by b.created_at desc, b.id limit 1) l on true
    cross join lateral (select count(*) as n, coalesce(sum(b.amount), 0) as total, coalesce(sum(b.tds_amount), 0) as tds from pii.finance_bill b
                        where b.vendor_id = v.id and b.cancelled_at is null and b.billed_on >= v_from and b.billed_on < v_from + interval '1 year') y
    where v.tenant_id = v_tenant), '[]');
end $$;

-- a vendor's tax numbers and usual head; a blank takes one away
create or replace function public.finance_vendor_save(p_id uuid, p_pan text, p_gstin text, p_kind text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := internal.finance_founder(); v_tenant uuid := public.my_tenant();
  v_pan text := nullif(upper(regexp_replace(coalesce(p_pan, ''), '\s', '', 'g')), ''); v_gstin text := nullif(upper(regexp_replace(coalesce(p_gstin, ''), '\s', '', 'g')), '');
  v_kind text := nullif(btrim(coalesce(p_kind, '')), ''); v_digits constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'; v_sum integer; v_other text;
begin
  perform from pii.finance_vendor where id = p_id and tenant_id = v_tenant for update;
  if not found then raise exception 'that vendor was not found'; end if;
  if v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then raise exception 'a PAN is five letters, four digits and a letter'; end if;
  if v_gstin is not null then
    if v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$' then raise exception 'a GSTIN is 15 letters and digits, with the PAN inside it'; end if;
    -- its last character is worked out from the other fourteen, so a slip in typing shows
    select sum(x.p / 36 + x.p % 36) into v_sum
    from (select (strpos(v_digits, substr(v_gstin, i, 1)) - 1) * (2 - i % 2) as p from generate_series(1, 14) i) x;
    if substr(v_digits, (36 - v_sum % 36) % 36 + 1, 1) <> right(v_gstin, 1) then raise exception 'that GSTIN has a mistyped letter or digit: check it against the bill'; end if;
    if v_pan <> substr(v_gstin, 3, 10) then raise exception 'the PAN is not the one inside that GSTIN'; end if;
    v_pan := substr(v_gstin, 3, 10);
    select name into v_other from pii.finance_vendor where tenant_id = v_tenant and gstin = v_gstin and id <> p_id;
    if found then raise exception 'that GSTIN is already on %', v_other; end if;
  end if;
  if v_kind is not null and not exists (select from internal.finance_heads(v_tenant) h where h.list = 'kinds' and h.name = v_kind) then raise exception 'choose what it is usually for'; end if;
  update pii.finance_vendor set pan = v_pan, gstin = v_gstin, usual_kind = v_kind, said_by = v_me, updated_at = now() where id = p_id;
end $$;

-- ------------------------------------------------------------------ grants and access

revoke all on function internal.finance_vendor_kept(), internal.finance_bill_vendor(), public.finance_vendors_get(), public.finance_vendor_save(uuid, text, text, text) from public;
revoke all on pii.finance_vendor from public;
do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine', 'anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then execute format('revoke all on pii.finance_vendor from %I', r); end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.finance_vendors_get(), public.finance_vendor_save(uuid, text, text, text) to app_web;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'finance_vendor', null, null, null, 'school_wide', 'whom the school pays, with their tax numbers; only through the finance doors (owners)')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
