-- STRNGRS: guests, mutual 1-to-1 pairs, the print queue and wall notifications.
-- Nothing is readable by the browser directly: RLS is on with no policies, and the
-- website/booth only reach the data through the SECURITY DEFINER functions below.

create table public.guests (
  code        text primary key,
  name        text not null check (length(trim(name)) between 1 and 40),
  age         int  not null check (age between 18 and 99),
  gender      text not null check (gender in ('male','female','non-binary','prefer not to say')),
  seeking     text[] not null check (cardinality(seeking) between 1 and 5
                 and seeking <@ array['male','female','non-binary','everyone','prefer not to say']),
  ig_share    boolean not null default false,   -- show my instagram to my match
  contact_ok  boolean not null default false,   -- strngrs may DM me (wall notice, follow-ups, next event)
  ig          text check (ig is null or ig ~ '^[A-Za-z0-9._]{1,30}$'),
  note        text not null check (length(trim(note)) between 1 and 280),   -- shown to their match at the booth
  answers     smallint[] not null check (cardinality(answers) = 25 and array_position(answers, null) is null and 1 <= all(answers) and 7 >= all(answers)),
  photo_ok    boolean not null check (photo_ok),
  terms_ok    boolean not null check (terms_ok),
  shot_at     timestamptz,                      -- first time they shot at the booth
  next_event  boolean,                          -- no-match guests: want to join the next strngrs? (null = not asked)
  created_at  timestamptz not null default now(),
  check (not (ig_share or contact_ok) or ig is not null)
);

-- one row per person: code → their match. Pairs are mutual, stored as two mirrored rows.
create table public.pairs (
  code       text primary key references public.guests(code) on delete cascade,
  match      text not null references public.guests(code) on delete cascade,
  score      numeric not null,
  created_at timestamptz not null default now()
);

-- "your match left their strip for you on the wall": staff send these by hand on Instagram
create table public.notifications (
  id         bigint generated always as identity primary key,
  code       text not null references public.guests(code) on delete cascade,   -- who to message
  from_code  text not null references public.guests(code) on delete cascade,   -- whose strip is on the wall
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  unique (code, from_code)
);

-- small row (realtime-friendly) + separate file row
create table public.print_jobs (
  id          bigint generated always as identity primary key,
  code        text,
  status      text not null default 'queued' check (status in ('queued','printing','printed','failed')),
  error       text,
  created_at  timestamptz not null default now(),
  printed_at  timestamptz
);
create table public.print_files (
  job_id bigint primary key references public.print_jobs(id) on delete cascade,
  jpeg   bytea not null
);

create table public.booth_config (
  id        int primary key default 1 check (id = 1),
  booth_key text not null
);
insert into public.booth_config (booth_key) values (substr(md5(random()::text || clock_timestamp()::text), 1, 12));

alter table public.guests       enable row level security;
alter table public.pairs        enable row level security;
alter table public.notifications enable row level security;
alter table public.print_jobs   enable row level security;
alter table public.print_files  enable row level security;
alter table public.booth_config enable row level security;

alter publication supabase_realtime add table public.print_jobs;

-- ---------------------------------------------------------------- matching
-- Is someone who is `seeking` open to a person of gender `g`?
create or replace function public.strngrs_accepts(seeking text[], g text)
returns boolean language sql immutable set search_path = public as $$
  select 'everyone' = any(seeking)
      or 'prefer not to say' = any(seeking)
      or (g <> 'prefer not to say' and g = any(seeking));
$$;

create or replace function public.strngrs_eligible(a public.guests, b public.guests)
returns boolean language sql immutable set search_path = public as $$
  select a.code <> b.code and strngrs_accepts(a.seeking, b.gender) and strngrs_accepts(b.seeking, a.gender);
$$;

-- Raw compatibility 0..1. Answers: 1 = strongly agree … 7 = strongly disagree.
-- Statements (1-based) are grouped into themes; each theme is the mean item similarity.
-- Item 4 ("easier to connect when the other person initiates") is complementary:
-- two people who both wait for the other score low, so it compares a+b against 8.
-- Item 22 duplicates item 21 in the deck and is left out.
create or replace function public.strngrs_compat(a smallint[], b smallint[])
returns numeric language plpgsql immutable set search_path = public as $$
declare
  themes int[][] := array[
    array[1,2,4,5,0,0,0,0],          -- social energy
    array[6,8,10,11,13,19,0,0],      -- emotional openness
    array[3,12,15,0,0,0,0,0],        -- space & independence
    array[7,14,24,0,0,0,0,0],        -- communication & conflict
    array[9,16,17,18,20,21,23,25]    -- commitment, effort & pace
  ];
  weights numeric[] := array[1.0, 1.2, 1.0, 1.3, 1.3];
  t int; k int; i int; s numeric; n int; total numeric := 0; wsum numeric := 0;
begin
  for t in 1..array_length(themes, 1) loop
    s := 0; n := 0;
    for k in 1..8 loop
      i := themes[t][k];
      continue when i = 0;
      if i = 4 then s := s + 1 - abs((a[i] + b[i]) - 8) / 6.0;
      else          s := s + 1 - abs(a[i] - b[i]) / 6.0;
      end if;
      n := n + 1;
    end loop;
    total := total + weights[t] * (s / n);
    wsum  := wsum + weights[t];
  end loop;
  return total / wsum;
end $$;

-- what we print: 60–99 %
create or replace function public.strngrs_pct(raw numeric)
returns int language sql immutable as $$
  select greatest(60, least(99, round(60 + (raw - 0.5) * 78)))::int;
$$;

-- Pre-event pairing (run with the service role: `select run_pairing();`).
-- Keeps any pair where someone has already shot; re-pairs everyone else greedily by highest
-- compatibility so pairs are mutual and exclusive. Whoever is left over stays unpaired.
create or replace function public.run_pairing()
returns int language plpgsql security definer set search_path = public as $$
declare r record; made int := 0;
begin
  lock table pairs in exclusive mode;
  delete from pairs p
   where not exists (select 1 from guests s where s.code in (p.code, p.match) and s.shot_at is not null);

  create temp table _taken on commit drop as select code from pairs;
  for r in
    select a.code ca, b.code cb, strngrs_compat(a.answers, b.answers) sc
      from guests a join guests b on a.code < b.code and strngrs_eligible(a, b)
     where a.code not in (select code from _taken) and b.code not in (select code from _taken)
     order by sc desc
  loop
    continue when exists (select 1 from _taken where code in (r.ca, r.cb));
    insert into pairs (code, match, score) values (r.ca, r.cb, r.sc), (r.cb, r.ca, r.sc);
    insert into _taken values (r.ca), (r.cb);
    made := made + 1;
  end loop;
  return made;
end $$;

-- ---------------------------------------------------------------- website
create or replace function public.register(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text; tries int := 0;
begin
  loop
    c := '';
    for i in 1..4 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from guests where code = c);
    tries := tries + 1;
    if tries > 50 then raise exception 'could not create a code, please try again'; end if;
  end loop;

  insert into guests (code, name, age, gender, seeking, ig_share, contact_ok, ig, note, answers, photo_ok, terms_ok)
  values (
    c,
    trim(p->>'name'),
    (p->>'age')::int,
    p->>'gender',
    array(select jsonb_array_elements_text(p->'seeking')),
    coalesce((p->>'ig_share')::boolean, false),
    coalesce((p->>'contact_ok')::boolean, false),
    case when coalesce((p->>'ig_share')::boolean, false) or coalesce((p->>'contact_ok')::boolean, false)
         then nullif(ltrim(trim(p->>'ig'), '@'), '') end,
    trim(p->>'note'),
    array(select (jsonb_array_elements_text(p->'answers'))::smallint),
    coalesce((p->>'photo_ok')::boolean, false),
    coalesce((p->>'terms_ok')::boolean, false)
  );
  return jsonb_build_object('code', c);
exception
  when check_violation or not_null_violation or invalid_text_representation then
    raise exception 'some answers look incomplete, please check and try again';
end $$;

-- ---------------------------------------------------------------- booth
create or replace function public.booth_check(p_key text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from booth_config where booth_key = p_key) then
    raise exception 'bad booth key' using errcode = '28000';
  end if;
end $$;

create or replace function public.booth_ping(p_key text)
returns boolean language plpgsql security definer set search_path = public as $$
begin perform booth_check(p_key); return true; end $$;

create or replace function public.booth_lookup(p_key text, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  g guests; m guests; pr pairs; best record;
begin
  perform booth_check(p_key);
  select * into g from guests where code = upper(trim(p_code));
  if not found then raise exception 'code not found' using errcode = 'P0002'; end if;

  select * into pr from pairs where code = g.code;
  if not found then
    lock table pairs in exclusive mode;
    select * into pr from pairs where code = g.code;           -- re-check after lock
    if not found then
      -- best eligible person who is still unpaired → new mutual pair.
      -- Nobody left (or nobody compatible at all): no match tonight, they carry over.
      select o.code, strngrs_compat(g.answers, o.answers) sc into best
        from guests o
       where strngrs_eligible(g, o) and not exists (select 1 from pairs x where x.code = o.code)
       order by sc desc limit 1;
      if found then
        insert into pairs (code, match, score) values (g.code, best.code, best.sc), (best.code, g.code, best.sc);
        select * into pr from pairs where code = g.code;
      end if;
    end if;
  end if;

  if pr.code is null then
    return jsonb_build_object('code', g.code, 'name', split_part(g.name, ' ', 1),
                              'ig', case when g.ig_share then g.ig end,
                              'contact_ok', g.contact_ok, 'match', null);
  end if;

  select * into m from guests where code = pr.match;
  return jsonb_build_object(
    'code', g.code,
    'name', split_part(g.name, ' ', 1),
    'ig', case when g.ig_share then g.ig end,
    'contact_ok', g.contact_ok,
    'match', jsonb_build_object(
      'code', m.code,
      'name', split_part(m.name, ' ', 1),
      'score', strngrs_pct(pr.score),
      'ig', case when m.ig_share then m.ig end,
      'note', m.note,
      'shot', m.shot_at is not null
    )
  );
end $$;

-- after the print is queued: remember they shot. If this is their first shot and their
-- match already shot (and may be messaged), queue a "your strip is on the wall" notice.
create or replace function public.booth_shot(p_key text, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g guests; m guests; first boolean; n int := 0;
begin
  perform booth_check(p_key);
  select * into g from guests where code = upper(trim(p_code));
  if not found then raise exception 'code not found' using errcode = 'P0002'; end if;
  first := g.shot_at is null;
  update guests set shot_at = coalesce(shot_at, now()) where code = g.code;
  if first then
    select o.* into m from pairs p join guests o on o.code = p.match where p.code = g.code;
    if found and m.shot_at is not null and m.contact_ok and m.ig is not null then
      insert into notifications (code, from_code) values (m.code, g.code) on conflict do nothing;
      get diagnostics n = row_count;
    end if;
  end if;
  return jsonb_build_object('notify', case when n > 0 then split_part(m.name, ' ', 1) end);
end $$;

-- no-match guests: "would you like to take part in our next strngrs event?"
create or replace function public.booth_next_event(p_key text, p_code text, p_yes boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform booth_check(p_key);
  update guests set next_event = p_yes where code = upper(trim(p_code));
end $$;

-- staff notify page: pending first, then the 30 most recently sent
create or replace function public.booth_notify_list(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform booth_check(p_key);
  return coalesce((
    select jsonb_agg(r order by r.sent is not null, case when r.sent is null then r.created end, r.sent desc)
      from (
        select n.id, split_part(g.name, ' ', 1) name, g.ig, g.code,
               split_part(f.name, ' ', 1) from_name, strngrs_pct(p.score) score,
               n.created_at created, n.sent_at sent
          from notifications n
          join guests g on g.code = n.code
          join guests f on f.code = n.from_code
          left join pairs p on p.code = n.code and p.match = n.from_code
         where n.sent_at is null
            or n.id in (select id from notifications where sent_at is not null order by sent_at desc limit 30)
      ) r), '[]'::jsonb);
end $$;

create or replace function public.booth_notify_done(p_key text, p_id bigint, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform booth_check(p_key);
  update notifications set sent_at = case when p_done then coalesce(sent_at, now()) end where id = p_id;
end $$;

-- queue a finished 4×6 page for the Mac print agent
create or replace function public.booth_print(p_key text, p_code text, p_jpeg text)
returns bigint language plpgsql security definer set search_path = public as $$
declare jid bigint;
begin
  perform booth_check(p_key);
  insert into print_jobs (code) values (upper(nullif(p_code, ''))) returning id into jid;
  insert into print_files (job_id, jpeg) values (jid, decode(p_jpeg, 'base64'));
  return jid;
end $$;

create or replace function public.booth_job(p_key text, p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare j print_jobs;
begin
  perform booth_check(p_key);
  select * into j from print_jobs where id = p_id;
  return jsonb_build_object('status', j.status, 'error', j.error);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.register(jsonb)                     to anon;
grant execute on function public.booth_ping(text)                    to anon;
grant execute on function public.booth_lookup(text, text)            to anon;
grant execute on function public.booth_shot(text, text)              to anon;
grant execute on function public.booth_next_event(text, text, boolean) to anon;
grant execute on function public.booth_notify_list(text)             to anon;
grant execute on function public.booth_notify_done(text, bigint, boolean) to anon;
grant execute on function public.booth_print(text, text, text)       to anon;
grant execute on function public.booth_job(text, bigint)             to anon;
grant execute on all functions in schema public to service_role;
