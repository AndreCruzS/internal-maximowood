-- "Reports to C-level" (7 Dec 2026): some sectors answer to the partners / C-levels together, not to one
-- person. Such a position has no reports_to and reports_to_leadership = true; it counts as answered for
-- the required direct-superior question. Choosing a person clears it.
-- Also: Architectural is a team of Operations; Anna Miguel is Marketing General Manager under Marcelo
-- and everyone else in Marketing reports to her.

begin;

alter table public.positions add column if not exists reports_to_leadership boolean not null default false;

create or replace function public.positions_leadership() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.reports_to is not null then new.reports_to_leadership := false; end if;
  return new;
end $$;
drop trigger if exists positions_leadership on public.positions;
create trigger positions_leadership before insert or update on public.positions
  for each row execute function public.positions_leadership();

create or replace function public.my_superior_missing() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select pos.department_id is not null and pos.reports_to is null and not pos.reports_to_leadership
    from public.people p
    join public.positions pos on pos.id = public.primary_position(p.id)
    where p.user_id = auth.uid() and p.rippling_id is null
  ), false)
$$;

-- The signed-in person answers "C-level / partners" as their direct superior.
create or replace function public.set_my_superior_leadership() returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.my_person_id();
  mine uuid;
begin
  if me is null then raise exception 'Link yourself to the org chart first'; end if;
  mine := public.primary_position(me);
  if mine is null then raise exception 'Add your position first'; end if;
  if public.my_onboarded() and (select reports_to from public.positions where id = mine) is not null then
    raise exception 'Ask an admin to change your direct superior';
  end if;
  update public.positions set reports_to = null, reports_to_leadership = true where id = mine;
  delete from public.team_relations where person_id = me and relation = 'superior';
end $$;
grant execute on function public.set_my_superior_leadership() to authenticated;
revoke execute on function public.set_my_superior_leadership() from anon;

-- Keicyane Teixeira: Architectural, an arm of Operations, answers to the C-levels.
update public.positions pos
set department_id = 'operations', team = 'Architectural', reports_to = null, reports_to_leadership = true
from public.people p
where p.id = pos.person_id and p.full_name = 'Keicyane Teixeira' and pos.title = 'Architectural';

-- Anna Miguel: Marketing General Manager under Marcelo; the rest of Marketing reports to her.
update public.positions set title = 'Marketing General Manager', team = 'Marketing'
where id::text like '5f272f7b%' and person_id = 'da6704ac-6955-51e3-81ed-45f56d5c66d4' and department_id = 'marketing';

update public.positions pos
set reports_to = anna.id
from public.positions anna, public.positions marcelo
where anna.person_id = 'da6704ac-6955-51e3-81ed-45f56d5c66d4' and anna.department_id = 'marketing'
  and marcelo.department_id = 'marketing' and marcelo.title = 'Diretor de Marketing'
  and pos.department_id = 'marketing' and pos.id not in (anna.id, marcelo.id)
  and pos.person_id <> anna.person_id
  and (pos.reports_to = marcelo.id or pos.reports_to is null or pos.reports_to not in (select id from public.positions where department_id = 'marketing'));

notify pgrst, 'reload schema';

commit;
