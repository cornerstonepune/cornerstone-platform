-- Ticket types from 18 months of parent notes (ADR 0263, Nimish 19 Dec 2026: "what kind of tickets should go where").
-- The school's old parent-notes app held 5,446 conversations about 152 children (June 2025 to December 2026). Read for
-- what they are about, they fall into 18 types in 4 groups; the seven types seeded with the desk (ADR 0233) were a draft
-- the dump was to replace. What changes:
--   * a type can name its own owner and who is told when it is late (`owner_role`, `escalate_roles`); null = its level's.
--     Fees go to the founders and daycare, transport, uniform and admissions to the office (ops), never to a class: in
--     the dump a third of the fee messages sent to the class were never answered. Above the type's level (a ticket
--     reopened or raised), the level's owner and escalation apply.
--   * a type can be kept from the class's educators (`class_sees` false): they neither see nor are alerted for it.
--   * a type carries the words that sort a parent's message into it (`words`, Python regular expressions with \b a
--     word edge, matched without case by engine/desk/classify.py). The most serious level that matches wins; at one level, the type listed
--     first. Rows, not code: Setup › Tickets shows them, and the school changes them there.
--   * a type whose words keep a message from the class whatever else it says (`keeps_private`, fees only): "discuss
--     the fee" is a fee ticket, not a meeting the class sees; it takes the most serious level its words matched.
--     Except a child's safety (`outranks_private`: injury, peer conflict): that type wins, and the fee type's
--     `seen_by` (the founders) are alerted as well.
--   * `concern` stays only for the parent console's concern form (no words: injury, a fight and an unsettled child are
--     their own types now, with different owners). `grievance` becomes "Complaint about the school".
-- ADDITIVE: seven columns with defaults, four functions redefined (no new function, no new table).

alter table ticket_type add column if not exists owner_role text;
alter table ticket_type add column if not exists escalate_roles text[];
alter table ticket_type add column if not exists class_sees boolean not null default true;
alter table ticket_type add column if not exists words text[] not null default '{}';
alter table ticket_type add column if not exists example text;
alter table ticket_type add column if not exists keeps_private boolean not null default false;
alter table ticket_type add column if not exists outranks_private boolean not null default false;

do $$ begin
  alter table ticket_type add constraint ticket_type_owner_role_fkey
    foreign key (tenant_id, owner_role) references role (tenant_id, code);
exception when duplicate_object then null;
end $$;

-- The levels as before; the types from the notes. A role the school lacks is left out, never invented. Written once, so
-- a school's edit is kept; `p_bring` (this migration only) brings the types a school has to the notes' map (the school had
-- not edited them: 19 Dec 2026, the desk not yet in use).
drop function if exists internal.ticket_seed(uuid);
create or replace function internal.ticket_seed(p_tenant uuid, p_bring boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into ticket_level (tenant_id, level, label, reply_minutes, clock, owner_role, escalate_roles, repeat_minutes,
                            auto_close_days)
  select p_tenant, v.level, v.label, v.minutes, v.clock,
         (select r.code from role r where r.tenant_id = p_tenant and r.code = v.owner),
         array(select r.code from role r where r.tenant_id = p_tenant and r.code = any (v.escalate) order by r.code),
         v.repeat, v.close_days
  from (values
    (4, 'Urgent', 60,  'always', 'head',        array['founder'],     30,   null::int),
    (3, 'High',   120, 'school', 'coordinator', array['head'],        120,  null),
    (2, 'Normal', 600, 'school', null,          array['coordinator'], 240,  null),
    (1, 'Low',    600, 'school', null,          array[]::text[],      null, 3)
  ) v (level, label, minutes, clock, owner, escalate, repeat, close_days)
  on conflict (tenant_id, level) do nothing;

  insert into ticket_type (tenant_id, code, group_label, label, level, ord, active, owner_role, escalate_roles,
                           class_sees, seen_by, words, example, keeps_private,
                           outranks_private)
  select p_tenant, v.code, v.grp, v.label, v.level, v.ord, true,
         (select r.code from role r where r.tenant_id = p_tenant and r.code = v.owner),
         case when v.escalate is null then null
              else array(select r.code from role r where r.tenant_id = p_tenant and r.code = any (v.escalate)
                         order by r.code) end,
         v.class_sees,
         array(select r.code from role r where r.tenant_id = p_tenant and r.code = any (v.seen) order by r.code),
         v.words, v.example, v.code = 'fees', v.code in ('injury', 'peer')
  from (values
    -- Day to day: the class's educators
    ('absence', 'Day to day', 'Absence / leave', 1, 1, null, null::text[], true, array[]::text[],
     array['\bleave\b', '\babsent', 'not (be )?(coming|attending)', 'won.?t be (coming|attending|able to (come|attend))',
           'will not (come|attend|be coming)', 'skip(ping)? (the )?school', 'out of (station|town)', '\btravell?ing\b',
           'home ?town', 'stay(ing)? (at )?home', 'keep(ing)? (him|her|them) (at )?home', 'not sending (him|her|them)',
           'rest(s|ing)? at home', 'miss(ing)? (the )?(school|first day|class)', 'not (be )?able to (come|attend)'],
     'Ayati will be on leave from 20th to 25th March.'),
    ('pickup', 'Day to day', 'Late, early or changed pickup', 2, 2, null, null, true, array[]::text[],
     array['\blate\b', '\bearly\b', 'pick(ing)? ?(him|her|them)? ?up', '\bpick ?up', '\bdrop(ping)?\b', 'half day',
           'collect (him|her|them)', '\b(nani|nana|dadi|dada|grand(pa|ma|father|mother|parents?))\b', '\bdriver\b',
           '\bdidi\b', 'running \d+ ?min', '\bpick(ing)?\b', 'keep (\w+ )?(till|until)'],
     'Running 10 minutes late. Her grandfather will pick her up today.'),
    ('health', 'Day to day', 'Health today', 2, 3, null, null, true, array[]::text[],
     array['fever', 'cough', '\bcold\b', 'vomit', '\bpuk(e|ed|ing)', '\brash', 'allerg', 'medicine', 'syrup', '\bdose\b',
           'doctor', '\bsick', 'unwell', 'not (feeling|keeping) well', 'stomach', 'loose motion', 'constipat', '\bpotty',
           'diaper', 'infection', 'hfmd', 'nebuli', 'inhaler', 'temperature', 'runny nose', 'injur', '\bhurt\b', '\bwound', 'bruise', '\bfell\b', 'sprain', 'swelling',
           'not well'],
     'She has a slight cold. The syrup is in her bag, please give it after lunch.'),
    ('food', 'Day to day', 'Food / tiffin', 2, 4, null, null, true, array[]::text[],
     array['\blunch', '\btiffin', '\bsnack', '\bmeal', '\bdabba', '(did ?n.?t|not) eat', '\beating\b',
           'came back (full|empty)'],
     'Her tiffin has been coming back full since March. Is she eating?'),
    ('belongings', 'Day to day', 'Lost belongings', 1, 5, null, null, true, array[]::text[],
     array['\bbottle', '\blost\b', 'missing', '\bforgot', 'left (his|her|the|it)', '\bshoes?\b', '\bcrocs', '\bjacket',
           '\bsweater', 'name tag', '(some|any)(one|body) else.?s', 'wrong (bag|bottle)'],
     'He came home wearing someone else''s shoes.'),
    -- Fees and services: never the class (Nimish 14 Dec 2026: fees stay with the founders for now)
    ('fees', 'Fees and services', 'Fees and payments', 2, 6, 'founder', array['founder', 'owner'], false,
     array['founder', 'owner'],
     array['\bfees?\b', 'payment', '\bpaid\b', '\bpay\b', 'invoice', 'receipt', 'instal+ment', 'refund', '\butr\b',
           'transaction', 'transferred'],
     'Paid the fee for Q2. Payment proof attached.'),
    ('daycare', 'Fees and services', 'Daycare booking', 2, 7, 'ops', array['coordinator'], false, array['ops'],
     array['day ?care', 'after.?school', 'evening (class|session)'],
     'Daycare for Friday from 9 am to 5 pm, please.'),
    ('transport', 'Fees and services', 'Transport / bus', 2, 8, 'ops', array['coordinator'], false, array['ops'],
     array['\bbus\b', '\bvan\b', 'transport', '\broute\b', 'tracking', 'live location'],
     'A different bus came today and nobody told us.'),
    ('uniform', 'Fees and services', 'Uniform, kit, books', 1, 9, 'ops', null, false, array['ops'],
     array['uniform', 't-?shirt', '\bkit\b', '\bbadge', 'stationer', 'dictionary', '\bsize\b', '\bkurta', 'study material', '\bbooks?\b'],
     'The T-shirt is too small. When can I exchange it?'),
    ('admissions', 'Fees and services', 'Admissions', 1, 10, 'ops', null, false, array['ops'],
     array['admission', '\bseats?\b', 'enquir', 'inquir', 'school visit'],
     'Are there seats in Grade 2 for next year?'),
    -- School life: the class's educators
    ('events', 'School life', 'Events, dress code', 1, 11, null, null, true, array[]::text[],
     array['sama+roh', 'sports day', 'annual day', '\bevents?\b', 'dress code', 'costume', 'celebrat', 'festival',
           'diwali', 'navratri', 'ganesh', 'field trip', 'picnic', 'competition', '\bdance', 'rehearsal', 'holidays? (start|list|calendar)', 'calendar'],
     'Is there a dress code for tomorrow?'),
    ('photos', 'School life', 'Photos, updates and app', 1, 12, null, null, true, array[]::text[],
     array['photo', 'picture', 'video', '\bdrive\b', 'not (been )?(told|informed)', 'were ?n.?t (told|informed)',
           'no (notification|update|message)', '\bapp\b', 'log ?in', '\blink\b', 'qr code', 'password'],
     'I couldn''t spot her in the Navratri photos.'),
    ('academics', 'School life', 'Homework and progress', 2, 13, null, null, true, array[]::text[],
     array['homework', 'assignment', 'worksheet', '\bexams?\b', '\btests?\b', 'assessment', 'evaluation',
           'report card', 'progress', 'planner', 'kriyo', 'portfolio', 'olympiad', 'phonics', 'notebook', 'review', '\bpta\b'],
     'Assignments are given but the notebooks never come home.'),
    -- Concerns: the coordinator, the head for an injury or a complaint
    ('meeting', 'Concerns', 'Meeting or call request', 3, 14, 'coordinator', array['head'], true, array[]::text[],
     array['(like|need|want|wanted) to (meet|talk|speak|discuss)', 'meet (you|with you)', 'speak (with|to) you',
           'talk to you', '\bone.?on.?one\b', '\b1 ?(on|-|:) ?1\b', 'face to face', '(can|could) (we|you|someone) (meet|connect|talk|speak|call)',
           'call me (today|back|at|when)', 'let me know a (good|convenient|comfortable) time'],
     'I need to speak with you urgently. Can we meet today?'),
    ('upset', 'Concerns', 'Child upset or not settling', 3, 15, 'coordinator', array['head'], true, array[]::text[],
     array['\bcr(y|ies|ying|ied)\b', '\btears', 'anxious', 'scared', '(does ?n.?t|does not|did ?n.?t|not) want(s)? to (go|come)',
           'clingy', 'not settl'],
     'Since a fight at school she cries before the bus every morning.'),
    ('peer', 'Concerns', 'Peer conflict', 3, 16, 'coordinator', array['head'], true, array[]::text[],
     array['\bbull(y|ied|ying)', '\bslap', '\bbit(e|es|ing|ten)\b', '(?s)^(?!.*\b(at (our |my |his |her |their )?home|in the park|won.?t be in school)\b).*\bhit(s|ting)?\b', 'push(ed|es|ing)? (him|her)',
           '\bfight(s|ing)? (with|between|in|at)\b', '\b(a|had|got into|in) (a )?fight\b', '\bteas(e|ed|ing)', '\bpinch', '\bkick', 'scratch',
           '\b(boy|girl|child|kid|classmate)s? (has |had )?(hit|bit|scratch|push|injur|slap|kick|pinch|shov)'],
     'Another child slaps her every day. What is the school doing about it?'),
    ('injury', 'Concerns', 'Injury at school', 4, 17, 'head', array['founder', 'owner'], true, array[]::text[],
     array['(?s)^(?!.*\b(at (our |my |his |her |their )?home|in the park|won.?t be in school)\b).*(injur|\bhurt|\bwound|bruise|\bbump|\bfell\b(?! asleep)|\bfall\b|\bbleed|\bswell|\bcut\b|sprain)[^.!?\n]{0,120}\b(at|in|from|during) (the )?(school|daycare|day care|gurukul|neev|class|sports)',
           '(?s)^(?!.*\b(at (our |my |his |her |their )?home|in the park|won.?t be in school)\b).*\b(at|in|from|during) (the )?(school|daycare|gurukul|neev|sports)[^.!?\n]{0,80}(injur|\bhurt|\bwound|bruise|\bbump|\bfell\b(?! asleep)|\bfall\b|\bbleed)'],
     'He has an injury near his eye from school yesterday.'),
    ('grievance', 'Concerns', 'Complaint about the school', 4, 18, 'head', array['founder', 'owner'], true,
     array[]::text[],
     array['disappointed (with|in|by|that) (the )?(school|you|this|how|your|nobody|no one)', 'unacceptable', '(i am|we are|i.?m|we.?re) not happy', 'not happy with', '(third|fourth|multiple|several) time',
           'again and again', 'careless', 'negligen', 'no response', '(raise|register|file) a complaint',
           'complaint (about|regarding|against)', 'taking this seriously', 'safety of (the )?(children|kids)'],
     'This is the third time and nobody has responded. This is unacceptable.'),
    -- the parent console's concern form (pii.parent_request kind 'concern'): sorted by a person, never by words
    ('concern', 'Concerns', 'Concern (parent form)', 3, 19, 'coordinator', array['head'], true, array[]::text[],
     array[]::text[], null),
    ('other', 'Other', 'Other', 2, 99, null, null, true, array[]::text[], array[]::text[], null)
  ) v (code, grp, label, level, ord, owner, escalate, class_sees, seen, words, example)
  on conflict (tenant_id, code) do update set
    group_label = excluded.group_label, label = excluded.label, level = excluded.level, ord = excluded.ord,
    active = true, owner_role = excluded.owner_role, escalate_roles = excluded.escalate_roles,
    class_sees = excluded.class_sees, seen_by = excluded.seen_by, words = excluded.words, example = excluded.example,
    keeps_private = excluded.keeps_private, outranks_private = excluded.outranks_private, updated_at = now()
  where p_bring;


end $$;

select internal.ticket_seed(id, true) from tenant;

-- As ADR 0238's, and a class's educators see only the types the class sees (`class_sees`). A ticket with no type is the
-- class's, as before. Desk readers still see every ticket; holders of a `seen_by` role every ticket of that type.
create or replace function internal.visible_tickets() returns setof ticket
language sql stable security definer set search_path = public, pii, pg_temp as $$
  select t.*
  from ticket t
  join pii.my_ticket_classes() m on true
  where t.tenant_id = public.my_tenant() and 'tickets' = any (public.my_rights())
    and (m.all_classes
      or (t.class_label in (
            select internal.class_label(sc.grade_code, sc.section) from school_class sc where sc.id = any (m.class_ids))
          and coalesce((select ty.class_sees from ticket_type ty
                        where ty.tenant_id = t.tenant_id and ty.code = t.type_code), true))
      or t.type_code in (
        select ty.code from ticket_type ty
        join internal.resolve_staff() me on me.tenant_id = ty.tenant_id
        join staff_role_grant g on g.tenant_id = me.tenant_id and g.staff_id = me.staff_id
          and g.valid_from <= internal.school_day(me.tenant_id, now())
          and (g.valid_to is null or g.valid_to > internal.school_day(me.tenant_id, now()))
        where g.role_code = any (ty.seen_by)))
$$;

-- As ADR 0238's, and a ticket whose type the class does not see alerts nobody in the class.
create or replace function public.ticket_push_targets(p_tenant uuid, p_ticket uuid, p_roles text[] default null)
returns table (endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public, pg_temp as $$
  with today as (select internal.school_day(p_tenant, now()) as d),
  t as (select tk.class_label, tk.type_code,
               coalesce((select ty.class_sees from ticket_type ty
                         where ty.tenant_id = p_tenant and ty.code = tk.type_code), true) as class_sees,
               coalesce((select cardinality(ty.seen_by) > 0 from ticket_type ty
                         where ty.tenant_id = p_tenant and ty.code = tk.type_code), false) as has_seen_by
        from ticket tk where tk.id = p_ticket and tk.tenant_id = p_tenant),
  grants as (
    select g.staff_id, g.role_code, g.school_class_id
    from staff_role_grant g
    join staff s on s.id = g.staff_id and s.tenant_id = p_tenant and s.active
    cross join today
    where g.tenant_id = p_tenant and g.valid_from <= today.d and (g.valid_to is null or g.valid_to > today.d)
  ),
  ticket_people as (  -- the tickets right, by a grant or by the main role
    select g.staff_id from grants g join role r on r.tenant_id = p_tenant and r.code = g.role_code
    where 'tickets' = any (r.rights)
    union
    select s.id from staff s join role r on r.tenant_id = p_tenant and r.code = s.role_code
    where s.tenant_id = p_tenant and s.active and 'tickets' = any (r.rights)
  ),
  who as (
    select g.staff_id from grants g
    where p_roles is not null and g.role_code = any (p_roles)
    union
    select g.staff_id from grants g, t
    where p_roles is null and t.class_label is not null and t.class_sees
      and g.school_class_id in (select sc.id from school_class sc where sc.tenant_id = p_tenant
                                  and internal.class_label(sc.grade_code, sc.section) = t.class_label)
    union
    select g.staff_id from grants g, t
    where p_roles is null and ((t.class_label is null and t.class_sees) or (not t.class_sees and not t.has_seen_by))
      and g.role_code in (select r.role_code from desk_reader r where r.tenant_id = p_tenant)
    union
    select g.staff_id from grants g, t
    join ticket_type ty on ty.tenant_id = p_tenant and ty.code = t.type_code
    where p_roles is null and g.role_code = any (ty.seen_by)
  )
  select p.endpoint, p.p256dh, p.auth from staff_push p
  where p.tenant_id = p_tenant and p.staff_id in (select staff_id from who intersect select staff_id from ticket_people)
$$;

-- As ADR 0233's, and the owner is the type's while the ticket sits at its type's level or lower; above it (reopened or
-- raised), the level's.
create or replace function public.my_tickets(p_state text default null)
returns table (id uuid, source text, conversation bigint, request_id uuid, class_label text, type_code text,
               type_label text, level integer, level_label text, owner_role text, state text, opened_at timestamptz,
               reply_due timestamptz, replied_at timestamptz, resolved_at timestamptz, late boolean)
language sql stable security definer set search_path = public, pii, pg_temp as $$
  select t.id, t.source, t.conversation, t.request_id, t.class_label, t.type_code, ty.label, t.level, l.label,
         case when t.level <= ty.level then coalesce(ty.owner_role, l.owner_role) else l.owner_role end,
         t.state, t.opened_at, t.reply_due, t.replied_at, t.resolved_at,
         (t.state = 'open' and t.replied_at is null and t.reply_due is not null and t.reply_due <= now())
  from internal.visible_tickets() t
  join ticket_level l on l.tenant_id = t.tenant_id and l.level = t.level
  left join ticket_type ty on ty.tenant_id = t.tenant_id and ty.code = t.type_code
  where (p_state is null or t.state = p_state)
    and (t.state = 'open' or t.resolved_at > now() - interval '30 days')
  order by (t.state = 'open') desc, t.reply_due nulls last, t.opened_at, t.id
$$;
