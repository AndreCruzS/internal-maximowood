-- Assign linked documents (the "Documents" list: Drive files, PDFs, sites) the same way as SOPs.
-- An assignment now points at a playbook OR a link. A playbook assignment closes when the person
-- confirms they've read it (as before); a document assignment closes when they mark it done.

begin;

alter table public.playbook_assignments alter column playbook_id drop not null;
alter table public.playbook_assignments add column if not exists link_id uuid references public.links (id) on delete cascade;
alter table public.playbook_assignments drop constraint if exists playbook_assignments_one_target;
alter table public.playbook_assignments add constraint playbook_assignments_one_target check (num_nonnulls(playbook_id, link_id) = 1);
create unique index if not exists playbook_assignments_open_link_idx on public.playbook_assignments (link_id, person_id) where completed_at is null and link_id is not null;

-- Who can send a document: admins, leaders, HR, and the document's department team (any team member for company-wide ones).
create or replace function public.can_assign_link(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    public.is_admin() or public.my_role() = 'leader' or public.in_department('hr')
    or exists (select 1 from public.links k where k.id = l and k.department_id is not null and public.in_department(k.department_id)),
    false)
$$;
grant execute on function public.can_assign_link(uuid) to authenticated;

create or replace function public.can_assign_item(pb uuid, l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case when pb is not null then public.can_assign_playbook(pb) when l is not null then public.can_assign_link(l) else false end
$$;
grant execute on function public.can_assign_item(uuid, uuid) to authenticated;

drop policy if exists "see assignments" on public.playbook_assignments;
drop policy if exists "assign" on public.playbook_assignments;
drop policy if exists "change assignment" on public.playbook_assignments;
drop policy if exists "remove assignment" on public.playbook_assignments;
create policy "see assignments" on public.playbook_assignments for select to authenticated
  using (person_id = public.my_person_id() or assigned_by = auth.uid() or public.can_assign_item(playbook_id, link_id));
create policy "assign" on public.playbook_assignments for insert to authenticated
  with check (public.can_assign_item(playbook_id, link_id) and assigned_by = auth.uid() and completed_at is null);
create policy "change assignment" on public.playbook_assignments for update to authenticated
  using (assigned_by = auth.uid() or public.can_assign_item(playbook_id, link_id))
  with check (assigned_by = auth.uid() or public.can_assign_item(playbook_id, link_id));
create policy "remove assignment" on public.playbook_assignments for delete to authenticated
  using (assigned_by = auth.uid() or public.can_assign_item(playbook_id, link_id));

-- The assignee marks a document as done (playbooks close by confirming "I've read it" instead).
create or replace function public.complete_my_assignment(a uuid) returns void
language sql security definer set search_path = public as $$
  update public.playbook_assignments set completed_at = now()
   where id = a and person_id = public.my_person_id() and link_id is not null and completed_at is null
$$;
grant execute on function public.complete_my_assignment(uuid) to authenticated;

-- To-dos for the home page and profile: open SOP and document assignments, and must-read policies to reconfirm.
drop function if exists public.my_playbook_todos();
create function public.my_playbook_todos()
returns table (playbook_id uuid, title text, kind text, due_on date, note text, since timestamptz, reason text,
               assignment_id uuid, link_id uuid, url text, assigned_by_person_id uuid)
language sql stable security definer set search_path = public as $$
  select a.playbook_id, p.title, p.kind, a.due_on, a.note, a.created_at, 'assigned', a.id, null::uuid, null::text, a.assigned_by_person_id
    from public.playbook_assignments a join public.playbooks p on p.id = a.playbook_id
   where a.person_id = public.my_person_id() and a.completed_at is null and p.status = 'published'
  union all
  select null::uuid, k.title, k.kind, a.due_on, a.note, a.created_at, 'document', a.id, k.id, k.url, a.assigned_by_person_id
    from public.playbook_assignments a join public.links k on k.id = a.link_id
   where a.person_id = public.my_person_id() and a.completed_at is null
  union all
  select p.id, p.title, p.kind, null::date, '', k.acked_at, 'reconfirm', null::uuid, null::uuid, null::text, null::uuid
    from public.playbook_acks k join public.playbooks p on p.id = k.playbook_id
   where k.user_id = auth.uid() and p.ack_required and p.status = 'published' and k.version < p.ack_version
     and not exists (select 1 from public.playbook_assignments a
                      where a.playbook_id = p.id and a.person_id = public.my_person_id() and a.completed_at is null)
  order by 4 nulls last, 6
$$;
grant execute on function public.my_playbook_todos() to authenticated;

commit;
