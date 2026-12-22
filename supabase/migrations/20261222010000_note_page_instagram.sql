-- The note page has an optional "your instagram ID" box for guests who didn't share theirs with
-- their match. It's kept for staff messages only: booth_lookup still shows ig to the match only
-- when ig_share is true, while the notify page and the export get every ID we have.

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
    nullif(ltrim(trim(p->>'ig'), '@'), ''),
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

-- staff notify page: every instagram ID we have (shared with the match or given on the note page)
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
