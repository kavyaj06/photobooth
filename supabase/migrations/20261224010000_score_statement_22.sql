-- Statement 22 was a copy of 21 in the Canva deck. The questionnaire now asks the real #22,
-- "Different interests don't prevent two people from being deeply compatible.", so scoring counts it
-- in "space & independence" (room for each person's own interests). Everything else is unchanged.

create or replace function public.strngrs_compat(a smallint[], b smallint[])
returns numeric language plpgsql immutable set search_path = public as $$
declare
  themes int[][] := array[
    array[1,2,4,5,0,0,0,0],          -- social energy
    array[6,8,10,11,13,19,0,0],      -- emotional openness
    array[3,12,15,22,0,0,0,0],       -- space & independence (+22: different interests)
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
