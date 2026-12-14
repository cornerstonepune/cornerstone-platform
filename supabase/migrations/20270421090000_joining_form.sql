-- The joining form (ADR 0234; Nimish, 14 Dec 2026: "when a child gets admitted we collect some basic info from the parent;
-- right now it's a Google Form; I want us to send a console form which, when the parent fills it, becomes part of the
-- child profile by default").
--
-- The Google Form was the school's whole admission form (85 questions). What the console asks after admission is what the
-- school needs to keep the child safe and well and does not already know (the admissions portal sends the name, birthday,
-- grade and parents): the child's details, health and allergies, growing up, emergency contacts, home and parents, and an
-- optional part about the child, then the parent's typed name as a signature. No Aadhaar (the school keeps no census
-- that needs it). The questions are the school's words, in config `joining_form.parts`, never in code.
--
-- * `pii.joining_form`: one table, rows never edited. A row is one of:
--     'ask'  — the school asks this child's family for the form (made by an admission from the portal, or by the office,
--              `via` 'admission' | 'office' | 'whatsapp' when the office opened the parent's WhatsApp chat with the link);
--     'part' — a parent saved one part (`part`, `answers`); a later save of the same part `supersedes` it;
--     'sign' — a parent signed (`signed_name`).
-- * Parent doors (the signed-in parent's id, as every pii.parent_* door): `pii.parent_joining_form(parent, child)` reads
--   the form for one child of their own family (asked, each part's current answers, signed); `pii.parent_joining_form_save
--   (parent, child, part, answers)` saves a part, checked against the questions (keys, kinds, options, lengths, the part's
--   required answers); part 'sign' with {"name": ...} signs once every part that is not optional is saved.
-- * Staff doors: `public.joining_form_of(child, actor)` gives each saved part a staff member may see, and logs the read:
--   everyday parts (details, health, contacts, about) need `children`; 'growing' (development and support needs) needs
--   the new right `child_health`; 'home' (address, parents' work) needs `families`. The page shows it only for a child the
--   person reaches (the child page's own class check). `public.joining_form_status()` (needs `families`): per child that
--   was asked, when, how many required parts are saved and when it was signed, no answers. `public.joining_form_ask(child,
--   via, actor)` (needs `families`) records an ask.
-- * Right `child_health` ("Development and support needs", sensitive): owner, founder, head, coordinator, deputy
--   coordinator, special educator and class educator (a class educator reaches only their own classes' children).
--
-- ADDITIVE ONLY: one table, six functions, one config row, one right. Written to run twice.

create table if not exists pii.joining_form (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenant(id) on delete cascade,
  child_id     uuid not null references public.child(id),
  kind         text not null check (kind in ('ask', 'part', 'sign')),
  via          text check (via in ('admission', 'office', 'whatsapp')),
  part         text check (part ~ '^[a-z_]+$'),
  answers      jsonb check (answers is null or jsonb_typeof(answers) = 'object'),
  signed_name  text check (signed_name is null or (btrim(signed_name) <> '' and length(signed_name) <= 120)),
  parent_id    uuid references public.parent(id),
  staff_id     uuid references public.staff(id),
  supersedes   uuid unique references pii.joining_form(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((kind = 'ask') = (via is not null)),
  check ((kind = 'part') = (part is not null and answers is not null)),
  check ((kind = 'sign') = (signed_name is not null)),
  check (kind = 'ask' or parent_id is not null)
);
create index if not exists joining_form_child_idx on pii.joining_form (child_id, kind);

-- The questions: the school's words. {name} is the child's first name.
insert into public.config (tenant_id, key, value, description)
select t.id, 'joining_form.parts', '{"declaration": "I confirm that what I have written is true and that nothing important about {name}''s health or needs has been left out. I will tell the school when anything changes.", "whatsapp": "Hello {parent}, welcome to Cornerstone! Please fill {name}''s onboarding form: health and allergies, emergency contacts and a little about {name}. It takes about 10 minutes and you can stop and come back. Open {link} and sign in with this WhatsApp number.", "parts": [{"code": "child", "title": "{name}''s details", "minutes": 2, "seen": "everyday", "questions": [{"key": "called", "label": "Name educators should use", "kind": "text", "hint": "A short name or nickname, if {name} has one"}, {"key": "gender", "label": "Gender", "kind": "choice", "options": ["Boy", "Girl"], "required": true}, {"key": "born_in", "label": "Place of birth", "kind": "text", "required": true}, {"key": "nationality", "label": "Nationality", "kind": "text", "required": true}, {"key": "languages_home", "label": "Languages spoken at home", "kind": "multi", "options": ["English", "Hindi", "Marathi", "Gujarati", "Kannada", "Tamil", "Telugu", "Bengali", "Other"], "required": true}, {"key": "languages_other", "label": "Other languages {name} understands well", "kind": "text"}]}, {"code": "health", "title": "Health and allergies", "minutes": 2, "seen": "everyday", "questions": [{"key": "allergic", "label": "Is {name} allergic to anything?", "kind": "yesno", "required": true, "hint": "Food, medicine, insects, dust"}, {"key": "allergy", "label": "What is {name} allergic to, and what happens?", "kind": "long", "when": "allergic"}, {"key": "food_avoid", "label": "Food {name} must not eat", "kind": "multi", "options": ["Peanuts", "Tree nuts", "Eggs", "Dairy", "Gluten", "Seafood", "Soy"], "hint": "Leave empty if there is none"}, {"key": "food_other", "label": "Any other food to avoid", "kind": "text"}, {"key": "medicine", "label": "Does {name} take any medicine regularly?", "kind": "yesno", "required": true}, {"key": "medicine_detail", "label": "Which medicine, how much and when?", "kind": "long", "when": "medicine"}, {"key": "blood_group", "label": "Blood group", "kind": "choice", "options": ["A+", "A−", "B+", "B−", "O+", "O−", "AB+", "AB−", "Don''t know"], "required": true}]}, {"code": "growing", "title": "Growing up", "minutes": 2, "seen": "growing", "questions": [{"key": "condition", "label": "Does {name} have a health condition, or a recent illness or operation, the school should know about?", "kind": "yesno", "required": true, "hint": "Asthma, fits, anything long-term"}, {"key": "condition_detail", "label": "Please tell us about it", "kind": "long", "when": "condition"}, {"key": "milestones", "label": "Were any milestones (walking, talking, playing with others) much later than for other children?", "kind": "yesno", "required": true}, {"key": "milestones_detail", "label": "Please tell us about it", "kind": "long", "when": "milestones"}, {"key": "outside_help", "label": "Has {name} had outside help, such as speech or occupational therapy?", "kind": "yesno", "required": true}, {"key": "outside_help_detail", "label": "Please tell us about it", "kind": "long", "when": "outside_help"}, {"key": "extra_support", "label": "Do you feel {name} may need extra support, even if nothing is diagnosed?", "kind": "yesno", "required": true}, {"key": "extra_support_detail", "label": "Please tell us about it", "kind": "long", "when": "extra_support"}, {"key": "new_people", "label": "How is {name} with new people and places?", "kind": "long"}]}, {"code": "contacts", "title": "Emergency contacts", "minutes": 1, "seen": "everyday", "hint": "Who we call in an emergency, in this order.", "questions": [{"key": "c1_name", "label": "First contact: name", "kind": "text", "required": true}, {"key": "c1_relation", "label": "Relation to {name}", "kind": "text", "required": true}, {"key": "c1_phone", "label": "Phone", "kind": "phone", "required": true}, {"key": "c2_name", "label": "Second contact: name", "kind": "text", "required": true}, {"key": "c2_relation", "label": "Relation to {name}", "kind": "text", "required": true}, {"key": "c2_phone", "label": "Phone", "kind": "phone", "required": true}, {"key": "c3_name", "label": "Third contact (if you like): name", "kind": "text"}, {"key": "c3_relation", "label": "Relation to {name}", "kind": "text"}, {"key": "c3_phone", "label": "Phone", "kind": "phone"}]}, {"code": "home", "title": "Home and parents", "minutes": 3, "seen": "family", "hint": "We write to both parents, so please give both mobiles and emails.", "questions": [{"key": "address", "label": "Home address", "kind": "long", "required": true}, {"key": "city", "label": "City", "kind": "text", "required": true}, {"key": "pin", "label": "PIN code", "kind": "pin", "required": true}, {"key": "mother_name", "label": "Mother''s full name", "kind": "text"}, {"key": "mother_phone", "label": "Mother''s mobile", "kind": "phone"}, {"key": "mother_email", "label": "Mother''s email", "kind": "email"}, {"key": "father_name", "label": "Father''s full name", "kind": "text"}, {"key": "father_phone", "label": "Father''s mobile", "kind": "phone"}, {"key": "father_email", "label": "Father''s email", "kind": "email"}, {"key": "mother_occupation", "label": "Mother''s work", "kind": "text"}, {"key": "mother_organisation", "label": "Mother''s organisation", "kind": "text"}, {"key": "mother_qualification", "label": "Mother''s qualification", "kind": "text"}, {"key": "father_occupation", "label": "Father''s work", "kind": "text"}, {"key": "father_organisation", "label": "Father''s organisation", "kind": "text"}, {"key": "father_qualification", "label": "Father''s qualification", "kind": "text"}, {"key": "guardian", "label": "Anyone else who looks after {name} a lot (name and relation)", "kind": "text"}, {"key": "guardian_language", "label": "The language they speak with {name}", "kind": "text"}]}, {"code": "about", "title": "Tell us about {name}", "minutes": 5, "seen": "everyday", "optional": true, "hint": "Every question here is optional: answer the ones you like.", "questions": [{"key": "interests", "label": "What does {name} love doing outside school?", "kind": "long"}, {"key": "strength", "label": "What is {name} best at?", "kind": "long"}, {"key": "hopes", "label": "What would you like {name} to learn at Cornerstone?", "kind": "long"}, {"key": "time", "label": "How do you spend time together?", "kind": "long"}, {"key": "community", "label": "How would you like to take part in the parent community?", "kind": "long"}, {"key": "from_parents", "label": "What has {name} picked up from each parent?", "kind": "long"}, {"key": "expectations", "label": "What are your long-term hopes for {name}?", "kind": "long"}, {"key": "foundation", "label": "What matters most to you in {name}''s early years at school?", "kind": "long"}, {"key": "why_us", "label": "What in your own experience led you to look for a different kind of school?", "kind": "long"}]}]}'::jsonb,
  'The joining form a parent fills after admission (ADR 0234), part by part. Each question: key (kept with the answer: never rename one that has answers), label and hint ({name} is the child''s first name), kind (text, long, yesno, choice, multi, phone, pin), options, required, and `when` (asked, and required, only when that yes/no question is yes). A part''s `seen` says who reads it: everyday (anyone who can open the child), growing (right child_health), family (right families). An optional part is never needed to sign. `whatsapp` is the message the office''s WhatsApp button writes in ({parent}, {name}, {link}). The office edits the words.'
from public.tenant t
on conflict (tenant_id, key) do nothing;

-- Whether a part's answers say everything the part needs: each required question answered, and each question asked
-- because a yes/no was yes answered too. Unknown keys, wrong kinds or options are refused by the save, not here.
create or replace function internal.joining_form_complete(p_part jsonb, p_answers jsonb) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select coalesce(bool_and(case
      when q ->> 'kind' = 'yesno' then jsonb_typeof(p_answers -> (q ->> 'key')) = 'boolean'
      when q ->> 'kind' = 'multi' then jsonb_array_length(coalesce(p_answers -> (q ->> 'key'), '[]')) > 0
      else btrim(coalesce(p_answers ->> (q ->> 'key'), '')) <> '' end)
    filter (where case when q ? 'when' then (p_answers ->> (q ->> 'when')) = 'true' else coalesce((q ->> 'required')::boolean, false) end),
    true)
  from jsonb_array_elements(p_part -> 'questions') q
$$;

-- The parent's read of one child's form: whether the school asked, each part's current answers, and the signature.
drop function if exists pii.parent_joining_form(uuid, uuid);
create or replace function pii.parent_joining_form(p_parent uuid, p_child uuid)
returns table (asked_at timestamptz, parts jsonb, signed_at timestamptz, signed_name text, first_name text, questions jsonb,
               held jsonb)
language plpgsql stable security definer set search_path = pii, public, pg_temp as $$
declare v_tenant uuid;
begin
  select fc.tenant_id into v_tenant from public.parent p
  join public.family_child fc on fc.family_id = p.family_id and fc.child_id = p_child
  join public.child c on c.id = fc.child_id and c.active
  where p.id = p_parent;
  if v_tenant is null then
    return;
  end if;
  return query
  select (select min(a.created_at) from pii.joining_form a where a.child_id = p_child and a.kind = 'ask'),
         coalesce((select jsonb_object_agg(f.part, jsonb_build_object('answers', f.answers, 'saved_at', f.created_at))
                   from pii.joining_form f where f.child_id = p_child and f.kind = 'part'
                     and not exists (select from pii.joining_form n where n.supersedes = f.id)), '{}'),
         s.created_at, s.signed_name, pc.first_name,
         (select c.value from public.config c where c.tenant_id = v_tenant and c.key = 'joining_form.parts'),
         -- what the school already holds (the child's home languages, the family's parents), so the form starts filled
         jsonb_build_object('languages', to_jsonb(coalesce(pc.home_languages, '{}')), 'parents',
         (select coalesce(jsonb_agg(jsonb_build_object('name', btrim(coalesce(pp.first_name, '') || ' ' || coalesce(pp.last_name, '')),
                                                       'phone', pp.phone, 'email', pp.email,
                                                       'relation', lower(coalesce(fp.relation, ''))) order by fp.created_at), '[]')
          from public.parent me join public.parent fp on fp.family_id = me.family_id
          join pii.parent pp on pp.parent_id = fp.id where me.id = p_parent))
  from pii.child pc
  left join lateral (select x.created_at, x.signed_name from pii.joining_form x where x.child_id = p_child and x.kind = 'sign'
                     order by x.created_at desc limit 1) s on true
  where pc.child_id = p_child;
end $$;

-- A parent saves one part (or signs, p_part 'sign', p_answers {"name": ...}). Refused (nothing written) with 42501 when
-- the child is not theirs or the school has not asked, 22023 when an answer is not one the question takes, 23514 when a
-- part misses a required answer or the form is signed with a part missing. Saving the same answers again writes nothing.
create or replace function pii.parent_joining_form_save(p_parent uuid, p_child uuid, p_part text, p_answers jsonb)
returns uuid
language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare
  v_tenant uuid; v_part jsonb; q jsonb; k text; v jsonb; v_kind text; v_prev pii.joining_form; made uuid; o jsonb;
  v_all jsonb; v_name text;
begin
  select fc.tenant_id into v_tenant from public.parent p
  join public.family_child fc on fc.family_id = p.family_id and fc.child_id = p_child
  join public.child c on c.id = fc.child_id and c.active
  where p.id = p_parent;
  if v_tenant is null or not exists (select from pii.joining_form a where a.child_id = p_child and a.kind = 'ask') then
    raise exception 'not a form this parent was asked for' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_answers, 'null')) <> 'object' then
    raise exception 'answers are an object' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('joining form'), hashtext(p_child::text));

  if p_part = 'sign' then
    v_name := btrim(coalesce(p_answers ->> 'name', ''));
    if v_name = '' or length(v_name) > 120 then
      raise exception 'a signature is a name' using errcode = '22023';
    end if;
    select c.value into v_all from public.config c where c.tenant_id = v_tenant and c.key = 'joining_form.parts';
    for o in select * from jsonb_array_elements(v_all -> 'parts') loop
      if not coalesce((o ->> 'optional')::boolean, false) and not exists (
           select from pii.joining_form f where f.child_id = p_child and f.kind = 'part' and f.part = o ->> 'code'
             and not exists (select from pii.joining_form n where n.supersedes = f.id)
             and internal.joining_form_complete(o, f.answers)) then
        raise exception 'part % is not filled yet', o ->> 'code' using errcode = '23514';
      end if;
    end loop;
    insert into pii.joining_form (tenant_id, child_id, kind, signed_name, parent_id)
    values (v_tenant, p_child, 'sign', v_name, p_parent) returning id into made;
    return made;
  end if;

  select p into v_part from public.config c, jsonb_array_elements(c.value -> 'parts') p
  where c.tenant_id = v_tenant and c.key = 'joining_form.parts' and p ->> 'code' = p_part;
  if v_part is null then
    raise exception 'no such part' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_answers) loop
    select x into q from jsonb_array_elements(v_part -> 'questions') x where x ->> 'key' = k;
    if q is null then
      raise exception 'no question %', k using errcode = '22023';
    end if;
    v_kind := q ->> 'kind';
    if jsonb_typeof(v) = 'null' then
      continue;
    elsif v_kind = 'yesno' then
      if jsonb_typeof(v) <> 'boolean' then raise exception '% is yes or no', k using errcode = '22023'; end if;
    elsif v_kind = 'multi' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20 or exists (
           select from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string' or not (q -> 'options') ? (e #>> '{}')) then
        raise exception '% is a list of its options', k using errcode = '22023';
      end if;
    elsif jsonb_typeof(v) <> 'string' then
      raise exception '% is words', k using errcode = '22023';
    elsif v_kind = 'choice' and v #>> '{}' <> '' and not (q -> 'options') ? (v #>> '{}') then
      raise exception '% is one of its options', k using errcode = '22023';
    elsif length(v #>> '{}') > (case when v_kind = 'long' then 2000 else 200 end) then
      raise exception '% is too long', k using errcode = '22023';
    elsif v_kind = 'phone' and btrim(v #>> '{}') <> '' and btrim(v #>> '{}') !~ '^\+?[0-9][0-9 -]{6,18}[0-9]$' then
      raise exception '% is a phone number', k using errcode = '22023';
    elsif v_kind = 'pin' and btrim(v #>> '{}') <> '' and btrim(v #>> '{}') !~ '^[1-9][0-9]{5}$' then
      raise exception '% is a six-digit PIN code', k using errcode = '22023';
    elsif v_kind = 'email' and btrim(v #>> '{}') <> '' and btrim(v #>> '{}') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception '% is an email address', k using errcode = '22023';
    end if;
  end loop;
  -- answers kept without empty ones, so a cleared answer reads as not given
  p_answers := (select coalesce(jsonb_object_agg(e.key, case when jsonb_typeof(e.value) = 'string' then to_jsonb(btrim(e.value #>> '{}')) else e.value end), '{}')
                from jsonb_each(p_answers) e
                where jsonb_typeof(e.value) <> 'null' and e.value <> '""'::jsonb and e.value <> '[]'::jsonb
                  and not (jsonb_typeof(e.value) = 'string' and btrim(e.value #>> '{}') = ''));
  if not internal.joining_form_complete(v_part, p_answers) then
    raise exception 'part % misses a needed answer', p_part using errcode = '23514';
  end if;
  select f.* into v_prev from pii.joining_form f where f.child_id = p_child and f.kind = 'part' and f.part = p_part
    and not exists (select from pii.joining_form n where n.supersedes = f.id);
  if v_prev.id is not null and v_prev.answers = p_answers then
    return v_prev.id;
  end if;
  insert into pii.joining_form (tenant_id, child_id, kind, part, answers, parent_id, supersedes)
  values (v_tenant, p_child, 'part', p_part, p_answers, p_parent, v_prev.id) returning id into made;
  -- "Home and parents" fills a missing email on the family's mother or father: the parent whose relation says so, or
  -- whose mobile matches the one given (last 10 digits). Only an empty email is filled; a name, a phone (the WhatsApp
  -- sign-in key) or a new parent (who would get sign-in) is never written here: the office adds those.
  if p_part = 'home' then
    foreach k in array array['mother', 'father'] loop
      if coalesce(p_answers ->> (k || '_email'), '') <> '' then
        update pii.parent pp set email = p_answers ->> (k || '_email'), updated_at = now()
        from public.parent me join public.parent fp on fp.family_id = me.family_id
        where me.id = p_parent and pp.parent_id = fp.id and coalesce(btrim(pp.email), '') = ''
          and (lower(coalesce(fp.relation, '')) = k
               or (right(regexp_replace(coalesce(p_answers ->> (k || '_phone'), ''), '\D', '', 'g'), 10) ~ '^[0-9]{10}$'
                   and right(regexp_replace(coalesce(pp.phone, ''), '\D', '', 'g'), 10)
                       = right(regexp_replace(p_answers ->> (k || '_phone'), '\D', '', 'g'), 10)));
      end if;
    end loop;
  end if;
  return made;
end $$;

-- What a member of staff reads of one child's form: each saved part they may see (by the part's `seen` and their rights),
-- who saved it and when, and the signature; every read is logged. A part they may not see is left out, never blanked.
create or replace function public.joining_form_of(p_child uuid, p_actor text)
returns table (part text, answers jsonb, saved_at timestamptz, saved_by text, kind text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me record; v_rights text[] := public.my_rights(); v_all jsonb;
begin
  select * into v_me from internal.resolve_staff();
  if v_me.staff_id is null or not ('children' = any (v_rights)) then
    raise exception 'only staff who may open children read a joining form' using errcode = '42501';
  end if;
  select c.value into v_all from config c where c.tenant_id = v_me.tenant_id and c.key = 'joining_form.parts';
  insert into access_log (tenant_id, actor, child_id, action)
  select v_me.tenant_id, coalesce(nullif(btrim(p_actor), ''), 'staff ' || v_me.staff_id), p_child, 'read_joining_form'
  where exists (select from pii.joining_form f where f.child_id = p_child and f.tenant_id = v_me.tenant_id);
  return query
  select f.part, f.answers, f.created_at, nullif(btrim(concat_ws(' ', pp.first_name, pp.last_name)), '')
           || coalesce(' (' || pa.relation || ')', ''), f.kind
  from pii.joining_form f
  left join parent pa on pa.id = f.parent_id
  left join pii.parent pp on pp.parent_id = f.parent_id
  where f.tenant_id = v_me.tenant_id and f.child_id = p_child and f.kind in ('part', 'sign')
    and (f.kind = 'sign' or (
      select case coalesce(p ->> 'seen', 'everyday') when 'growing' then 'child_health' = any (v_rights)
                  when 'family' then 'families' = any (v_rights) else true end
      from jsonb_array_elements(v_all -> 'parts') p where p ->> 'code' = f.part))
  order by f.created_at, f.id;
end $$;

-- The office's view of who was asked and how far each family got: no answers, only dates and counts.
create or replace function public.joining_form_status()
returns table (child_id uuid, asked_at timestamptz, whatsapp_at timestamptz, parts_done int, parts_needed int, signed_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me record; v_all jsonb;
begin
  select * into v_me from internal.resolve_staff();
  if v_me.staff_id is null or not ('families' = any (public.my_rights())) then
    raise exception 'only staff who may open families see joining forms' using errcode = '42501';
  end if;
  select c.value into v_all from config c where c.tenant_id = v_me.tenant_id and c.key = 'joining_form.parts';
  return query
  select a.child_id, min(a.created_at), max(a.created_at) filter (where a.via = 'whatsapp'),
         (select count(distinct f.part)::int from pii.joining_form f
          join jsonb_array_elements(v_all -> 'parts') p on p ->> 'code' = f.part and not coalesce((p ->> 'optional')::boolean, false)
          where f.child_id = a.child_id and f.kind = 'part' and not exists (select from pii.joining_form n where n.supersedes = f.id)),
         (select count(*)::int from jsonb_array_elements(v_all -> 'parts') p where not coalesce((p ->> 'optional')::boolean, false)),
         (select max(s.created_at) from pii.joining_form s where s.child_id = a.child_id and s.kind = 'sign')
  from pii.joining_form a
  where a.tenant_id = v_me.tenant_id and a.kind = 'ask'
  group by a.child_id;
end $$;

-- The office asks a family for a child's form ('office'), or records that it opened the parent's WhatsApp chat with
-- the link ('whatsapp'). Nothing is sent from here.
create or replace function public.joining_form_ask(p_child uuid, p_via text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me record; made uuid;
begin
  select * into v_me from internal.resolve_staff();
  if v_me.staff_id is null or not ('families' = any (public.my_rights())) then
    raise exception 'only staff who may open families ask for a joining form' using errcode = '42501';
  end if;
  if p_via not in ('office', 'whatsapp') then
    raise exception 'the office asks in person or on WhatsApp' using errcode = '22023';
  end if;
  if not exists (select from child c join family_child fc on fc.child_id = c.id
                 where c.id = p_child and c.tenant_id = v_me.tenant_id and c.active) then
    raise exception 'no such child in a family' using errcode = '22023';
  end if;
  insert into pii.joining_form (tenant_id, child_id, kind, via, staff_id)
  values (v_me.tenant_id, p_child, 'ask', p_via, v_me.staff_id) returning id into made;
  return made;
end $$;

revoke all on function internal.joining_form_complete(jsonb, jsonb),
  pii.parent_joining_form(uuid, uuid), pii.parent_joining_form_save(uuid, uuid, text, jsonb),
  public.joining_form_of(uuid, text), public.joining_form_status(), public.joining_form_ask(uuid, text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_joining_form(uuid, uuid), pii.parent_joining_form_save(uuid, uuid, text, jsonb),
      public.joining_form_of(uuid, text), public.joining_form_status(), public.joining_form_ask(uuid, text) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select, insert on pii.joining_form to app_engine;
  end if;
end $$;

-- The right: in the vocabulary (sensitive: a child's development and support needs), given to the roles that look after
-- a child's development. A class educator reaches only their own classes' children.
update public.config c
set value = (select jsonb_agg(r order by i) from (
    select r, i from jsonb_array_elements(c.value) with ordinality x (r, i)
    union all
    select '{"code": "child_health", "label": "Development and support needs", "group": "teaching", "sensitive": true}'::jsonb,
           (select i from jsonb_array_elements(c.value) with ordinality y (r, i) where r ->> 'code' = 'children') + 0.5) z)
where c.key = 'access.rights' and jsonb_typeof(c.value) = 'array'
  and not exists (select from jsonb_array_elements(c.value) r where r ->> 'code' = 'child_health');

update role r set rights = array(select distinct x from unnest(r.rights || array['child_health']) x order by x), updated_at = now()
where r.code in ('owner', 'founder', 'head', 'coordinator', 'deputy_coordinator', 'special_educator', 'class_teacher')
  and not 'child_health' = any (r.rights);

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'joining_form', 'staff', 'id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
