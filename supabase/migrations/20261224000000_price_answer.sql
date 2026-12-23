-- Test run: "what would you pay to experience strngrs in person?" (₹150–₹550 slider on the
-- questionnaire's last slide). Nullable, so real-event guests don't need it.
alter table public.guests add column if not exists price smallint check (price between 150 and 550);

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

  insert into guests (code, name, age, gender, seeking, ig_share, ig, note, answers, photo_ok, terms_ok, price)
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
    coalesce((p->>'terms_ok')::boolean, false),
    nullif(p->>'price', '')::smallint
  );
  return jsonb_build_object('code', c);
exception
  when check_violation or not_null_violation or invalid_text_representation then
    raise exception 'some answers look incomplete, please check and try again';
end $$;

