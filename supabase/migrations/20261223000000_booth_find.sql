-- Staff page "find a code": a guest who lost their booth code (dead phone, cleared browser)
-- tells staff their name, staff search it on the notify page and read the code back.
-- Booth-key protected like the other booth_* functions; at most 5 rows, at least 2 letters.
create or replace function public.booth_find(p_key text, p_q text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q text := lower(trim(coalesce(p_q, '')));
begin
  perform booth_check(p_key);
  q := ltrim(q, '@');
  if length(q) < 2 then return '[]'::jsonb; end if;
  q := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return coalesce((
    select jsonb_agg(r) from (
      select g.code,
             split_part(g.name, ' ', 1) first,
             nullif(left(split_part(trim(g.name), ' ', 2), 1), '') initial,
             g.age, g.ig
        from guests g
       where lower(g.name) like '%' || q || '%' or lower(coalesce(g.ig, '')) like '%' || q || '%'
       order by lower(g.name), g.created_at
       limit 5
    ) r), '[]'::jsonb);
end $$;

revoke all on function public.booth_find(text, text) from public, anon, authenticated;
grant execute on function public.booth_find(text, text) to anon;
grant execute on function public.booth_find(text, text) to service_role;
