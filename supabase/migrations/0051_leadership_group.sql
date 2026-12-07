-- The partners people report to together (7 Dec 2026): Giovani Miguel, Joao Costa and Joao Augusto
-- Fugiwara (Guto). The org chart draws them in one band, and positions that report to "C-level / partners,
-- together" hang under the band. Admins choose who's in it (positions.leadership_group).
-- Data: Finance, Marketing and Operations heads report to the group; PR reports to Guto, outside
-- Marketing; Silmara Godoy and Renan Renan report to Vinicios Peres.

begin;

alter table public.positions add column if not exists leadership_group boolean not null default false;

update public.positions set leadership_group = true
where id in (
  select pos.id from public.positions pos join public.people p on p.id = pos.person_id
  where p.full_name in ('Giovani Miguel', 'Joao Costa', 'Joao Augusto Fugiwara') and pos.department_id is null
);

-- Heads of Finance, Marketing and Operations → the group.
update public.positions pos set reports_to = null, reports_to_leadership = true
from public.people p
where p.id = pos.person_id and pos.reports_to is null and (
  (p.full_name = 'Paulo Renelli' and pos.title = 'CFO') or
  (p.full_name = 'Marcelo Guimarães' and pos.title = 'Diretor de Marketing') or
  (p.full_name = 'Alexandra Perraro' and pos.title = 'Director of Strategic Operations')
);

-- PR: directly under Guto, not Marketing.
update public.positions pos
set department_id = null, team = 'PR',
    reports_to = (select public.primary_position(id) from public.people where full_name = 'Joao Augusto Fugiwara')
from public.people p
where p.id = pos.person_id and p.full_name = 'Ana Luiza Caovilla' and pos.title = 'PR';

-- Finance: Silmara and Renan report to Vinicios.
update public.positions pos
set reports_to = (select public.primary_position(id) from public.people where full_name = 'Vinicios Peres')
from public.people p
where p.id = pos.person_id and p.full_name in ('Silmara Godoy', 'Renan Renan') and pos.department_id = 'finance';

notify pgrst, 'reload schema';

commit;
