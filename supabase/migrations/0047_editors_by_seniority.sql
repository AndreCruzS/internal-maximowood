-- Department page editors, tightened (7 Dec 2026):
--  • Only people on the department (a position in it) can be its editors, and an editor who leaves the
--    department stops being one.
--  • Only admins, partners / presidents and C-levels (any department) and the department's own
--    directors choose editors. The department leader role and page owners no longer do.
--  • Seniority = the position's saved level, else read from the job title, exactly like the org chart
--    (src/lib/orgLevels.ts): 1 partner · 2 C-level · 3 director · 4 manager · 5 lead · 6 specialist · 7 intern.

begin;

create or replace function public.position_level(title text, saved int) returns int
language sql immutable set search_path = public as $$
  select case
    when saved between 1 and 7 then saved
    when title ~* '\m(estagi[aá]ri[oa]|intern|pasante|becari[oa]|trainee|aprendiz)\M' then 7
    when title ~* '\m(s[oó]ci[oa]|partner|co-?founder|founder|fundador[a]?|co-?fundador[a]?)\M' then 1
    when title ~* '\mpresident[ea]?\M' and title !~* '\mvice[- ]president' then 1
    when title ~* '\m(vp|vice[- ]president[ea]?)\M' then 3
    when title ~* '\m(ceo|coo|cco|cfo|cto|cmo|cio|chro|cro|cpo|chief)\M' then 2
    when title ~* '\m(diretor[a]?|director[a]?)\M' then 3
    when title ~* '\m(gestor[a]?|gerente|manager|head|jef[ea])\M' then 4
    when title ~* '\m(coordenador[a]?|coordinador[a]?|coordinator|supervisor[a]?|lead|l[ií]der|leader)\M' then 5
    else 6
  end
$$;
grant execute on function public.position_level(text, int) to authenticated;

-- Someone with a position in the department.
create or replace function public.is_department_member(dept text, person uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select dept is not null and person is not null
     and exists (select 1 from public.positions where person_id = person and department_id = dept)
$$;
grant execute on function public.is_department_member(text, uuid) to authenticated;

-- Admins; partners and C-levels for every department; directors for their own department.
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
  )
$$;

-- An editor counts only while still on the department.
create or replace function public.is_department_editor(dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select dept is not null and exists (
    select 1 from public.department_editors e join public.people p on p.id = e.person_id
    where e.department_id = dept and p.user_id = auth.uid() and p.active
      and public.is_department_member(dept, p.id)
  )
$$;

drop policy if exists "add editors" on public.department_editors;
create policy "add editors" on public.department_editors for insert to authenticated
  with check (public.can_choose_editors(department_id) and public.is_department_member(department_id, person_id) and not can_choose);
drop policy if exists "remove editors" on public.department_editors;
create policy "remove editors" on public.department_editors for delete to authenticated
  using (public.can_choose_editors(department_id));

-- Editors chosen earlier who aren't on the department.
delete from public.department_editors e where not public.is_department_member(e.department_id, e.person_id);

notify pgrst, 'reload schema';

commit;
