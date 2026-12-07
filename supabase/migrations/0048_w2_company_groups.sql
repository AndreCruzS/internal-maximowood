-- W2 employees on the org chart, grouped by company (7 Dec 2026):
--  • Everyone on the W2 roster (0040) who isn't in the intranet yet becomes a person. The 0040 trigger
--    sets W2, US, payroll entity and holiday calendar and links the roster row.
--  • Each gets a placeholder position "Employee · <company>" in a company group, no department and
--    no superior. The org chart shows the group as one collapsible card until they sign in.
--  • When the person answers the welcome questionnaire (title / department), the position stops being a
--    placeholder and leaves the group; the direct-superior step then places it.
--  • Anna Miguel answers for Commercial and Marketing: editor of both pages, and she chooses their editors.

begin;

alter table public.positions add column if not exists placeholder boolean not null default false;

-- A placeholder that gets a real title or department is a real position.
create or replace function public.positions_unplace() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.placeholder and new.placeholder
     and (new.title is distinct from old.title or new.department_id is distinct from old.department_id) then
    new.placeholder := false;
    if new.team is not distinct from old.team then new.team := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists positions_unplace on public.positions;
create trigger positions_unplace before update on public.positions
  for each row execute function public.positions_unplace();

-- People from the roster who aren't here yet.
with missing as (
  select r.name, r.entity from public.hr_w2_roster r
  where r.person_id is null
    and not exists (select 1 from public.people p where public.name_key(p.full_name) = public.name_key(r.name))
)
insert into public.people (full_name, first_name, last_name, company_id, active)
select name, split_part(name, ' ', 1), regexp_replace(name, '^\S+\s*', ''),
       case when entity ilike 'GMX%' then 'gmx' else 'lumberplus' end, true
from missing;

-- One placeholder position each, for roster people with no position.
insert into public.positions (person_id, title, department_id, team, reports_to, sort, placeholder)
select p.id,
       case when r.entity ilike 'GMX%' then 'Employee · GMX Holding' else 'Employee · Lumber Plus' end,
       null,
       case when r.entity ilike 'GMX%' then 'GMX Holding' else 'Lumber Plus' end,
       null,
       2000 + row_number() over (order by r.entity, r.name),
       true
from public.hr_w2_roster r join public.people p on p.id = r.person_id
where p.active and not exists (select 1 from public.positions x where x.person_id = p.id);

-- Anna Miguel: Commercial and Marketing.
create or replace function public.can_choose_editors(dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select dept is not null and (
    coalesce(public.is_admin(), false)
    or exists (
      select 1 from public.positions pos join public.people p on p.id = pos.person_id
      where p.user_id = auth.uid() and p.active
        and (public.position_level(pos.title, pos.level) <= 2
             or (public.position_level(pos.title, pos.level) = 3 and pos.department_id = dept))
    )
    -- Department owners, granted by an admin (can_choose rows can't be added from the app).
    or exists (
      select 1 from public.department_editors e join public.people p on p.id = e.person_id
      where e.department_id = dept and e.can_choose and p.user_id = auth.uid() and p.active
        and public.is_department_member(dept, p.id)
    )
  )
$$;

insert into public.department_editors (department_id, person_id, can_choose, added_by)
select d, 'da6704ac-6955-51e3-81ed-45f56d5c66d4'::uuid, true, null
from unnest(array['commercial', 'marketing']) d
where exists (select 1 from public.people where id = 'da6704ac-6955-51e3-81ed-45f56d5c66d4')
on conflict (department_id, person_id) do update set can_choose = true;

notify pgrst, 'reload schema';

commit;
