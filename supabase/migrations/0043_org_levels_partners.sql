-- Org chart (3 Dec 2026): partners get their own row on top of everyone, above the C-levels.
--  • positions.level goes from 6 to 7 levels:
--      1 partner · 2 C-level · 3 director · 4 manager · 5 coordinator / lead · 6 specialist / analyst · 7 intern
--  • Levels an admin already set move down one (old 2 director → 3, …). An old 1 ("Partner / C-level")
--    becomes 1 when the title says partner / sócio / founder, else 2 (C-level).
--  • Null levels keep being read from the job title in the app (src/lib/orgLevels.ts).

begin;

alter table public.positions drop constraint if exists positions_level_check;

-- positions_guard (0020) keeps a non-admin from changing level; a migration has no signed-in admin.
alter table public.positions disable trigger positions_guard;

update public.positions
set level = case
  when level = 1 then
    case when title ~* '\m(s[oó]ci[oa]|partner|co-?founder|founder|co-?fundador[a]?|fundador[a]?)\M' then 1 else 2 end
  else level + 1
end
where level is not null;

alter table public.positions enable trigger positions_guard;

alter table public.positions add constraint positions_level_check check (level between 1 and 7);

notify pgrst, 'reload schema';

commit;
