-- The questionnaire no longer asks "can we message you on instagram?".
-- Guests opt in by sending us their own "hi strngrs! my code is XXXX" DM from the done screen,
-- so staff can find their chat by the code. contact_ok goes away; ig is kept only to show to the match.

alter table public.guests drop constraint if exists guests_check;
alter table public.guests drop column if exists contact_ok;
alter table public.guests add constraint guests_ig_shared_check check (not ig_share or ig is not null);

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

  insert into guests (code, name, age, gender, seeking, ig_share, ig, note, answers, photo_ok, terms_ok)
  values (
    c,
    trim(p->>'name'),
    (p->>'age')::int,
    p->>'gender',
    array(select jsonb_array_elements_text(p->'seeking')),
    coalesce((p->>'ig_share')::boolean, false),
    case when coalesce((p->>'ig_share')::boolean, false) then nullif(ltrim(trim(p->>'ig'), '@'), '') end,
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
                              'ig', case when g.ig_share then g.ig end, 'match', null);
  end if;

  select * into m from guests where code = pr.match;
  return jsonb_build_object(
    'code', g.code,
    'name', split_part(g.name, ' ', 1),
    'ig', case when g.ig_share then g.ig end,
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
-- match already shot, queue a "your strip is on the wall" notice for the match.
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
    if found and m.shot_at is not null then
      insert into notifications (code, from_code) values (m.code, g.code) on conflict do nothing;
      get diagnostics n = row_count;
    end if;
  end if;
  return jsonb_build_object('notify', case when n > 0 then split_part(m.name, ' ', 1) end);
end $$;

-- staff notify page: ig is only known for guests who shared it with their match
create or replace function public.booth_notify_list(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform booth_check(p_key);
  return coalesce((
    select jsonb_agg(r order by r.sent is not null, case when r.sent is null then r.created end, r.sent desc)
      from (
        select n.id, split_part(g.name, ' ', 1) name, case when g.ig_share then g.ig end ig, g.code,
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
