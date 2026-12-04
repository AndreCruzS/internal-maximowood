-- Department page editors (3 Dec 2026): each department leader, or people the leader chooses, can add
-- tools, documents (links), playbooks and FAQs to their department page from the intranet. No SQL needed.
--  • department_editors: who edits which department page. can_choose = "page owner": may also choose editors.
--  • Who chooses: admins (any department, and only they make page owners), the department's leader
--    (profiles.role = 'leader' on that department) and its page owners (plain editors only).
--  • Editors get the department's content rights on links (tools + documents), FAQs and playbooks.
--    Nothing else: news, onboarding, vendors, people and the org chart keep their rules (can_manage unchanged).
--  • Keyed by people.id, so a leader can pick someone before their first sign-in.

begin;

create table if not exists public.department_editors (
  department_id text not null references public.departments (id) on delete cascade,
  person_id     uuid not null references public.people (id) on delete cascade,
  can_choose    boolean not null default false,
  added_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  primary key (department_id, person_id)
);
create index if not exists department_editors_person_idx on public.department_editors (person_id);

create or replace function public.is_department_editor(dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select dept is not null and exists (
    select 1 from public.department_editors e join public.people p on p.id = e.person_id
    where e.department_id = dept and p.user_id = auth.uid() and p.active
  )
$$;
grant execute on function public.is_department_editor(text) to authenticated;

create or replace function public.can_choose_editors(dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select dept is not null and (
    coalesce(public.is_admin(), false)
    or (public.my_role() = 'leader' and dept = public.my_department())
    or exists (
      select 1 from public.department_editors e join public.people p on p.id = e.person_id
      where e.department_id = dept and e.can_choose and p.user_id = auth.uid() and p.active
    )
  )
$$;
grant execute on function public.can_choose_editors(text) to authenticated;

alter table public.department_editors enable row level security;
grant select, insert, update, delete on public.department_editors to authenticated;

drop policy if exists "read editors" on public.department_editors;
create policy "read editors" on public.department_editors for select to authenticated using (true);
drop policy if exists "add editors" on public.department_editors;
create policy "add editors" on public.department_editors for insert to authenticated
  with check (public.can_choose_editors(department_id) and (not can_choose or public.is_admin()));
drop policy if exists "change editors" on public.department_editors;
create policy "change editors" on public.department_editors for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "remove editors" on public.department_editors;
create policy "remove editors" on public.department_editors for delete to authenticated
  using (public.can_choose_editors(department_id) and (not can_choose or public.is_admin()));

-- Editors may write their department's links, FAQs and playbooks: "… or is_department_editor(department_id)"
-- is added to those tables' department policies (rewritten in place, as 0041 does, so earlier changes stay).
do $$
declare
  p record;
  roles text;
  stmt text;
  extra constant text := ' OR public.is_department_editor(department_id)';
begin
  for p in
    select * from pg_policies
    where schemaname = 'public' and tablename in ('links', 'faqs', 'playbooks')
      and coalesce(qual, '') || coalesce(with_check, '') ~ 'department_id'
      and coalesce(qual, '') || coalesce(with_check, '') !~ 'is_department_editor'
  loop
    select string_agg(quote_ident(r), ', ') into roles from unnest(p.roles) r;
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    stmt := format('create policy %I on %I.%I as %s for %s to %s', p.policyname, p.schemaname, p.tablename, p.permissive, p.cmd, roles);
    if p.qual is not null then stmt := stmt || ' using ((' || p.qual || ')' || extra || ')'; end if;
    if p.with_check is not null then stmt := stmt || ' with check ((' || p.with_check || ')' || extra || ')'; end if;
    execute stmt;
    raise notice 'editors: %.% "%"', p.schemaname, p.tablename, p.policyname;
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;
