-- Restricted admins (13 Nov 2026): an admin who has every admin power EXCEPT managing every
-- department's content. They manage their own department's content like a leader.
--   * profiles.content_scope: 'all' (default, full admin) | 'own' (own department only).
--   * is_content_admin(): admin with content_scope 'all'. It replaces is_admin() in the content rules:
--     links/documents, news (+ comments, images), FAQs, kudos, polls, playbooks/SOPs (+ history,
--     images, import files) and the brand kit. HR, IT, Finance, Procurement, Recruiting, people,
--     org chart, settings and everything else keep using is_admin() and stay unchanged.
--   * Company-wide posts (no department) need a full admin.
--   * profiles.role / content_scope / department_id are not writable from the app (only SQL).
--   * Gabriela Traya becomes a restricted admin.

begin;

alter table public.profiles add column if not exists content_scope text not null default 'all'
  check (content_scope in ('all', 'own'));

create or replace function public.is_content_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' and content_scope = 'all' from public.profiles where user_id = auth.uid()), false)
$$;
grant execute on function public.is_content_admin() to authenticated;

-- Full admins manage everything; leaders and restricted admins manage their own department.
create or replace function public.can_manage(dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_content_admin()
      or (public.my_role() in ('leader', 'admin') and dept is not null and dept = public.my_department())
$$;

-- Swap is_admin() → is_content_admin() in the content policies (rewritten in place, so any later
-- changes to these policies are kept).
do $$
declare
  p record;
  roles text;
  stmt text;
begin
  for p in
    select * from pg_policies
    where (qual ~ 'is_admin\(\)' or with_check ~ 'is_admin\(\)')
      and (
        (schemaname = 'public' and tablename in ('links', 'news', 'news_comments', 'faqs', 'kudos', 'polls', 'playbooks', 'playbook_versions'))
        or (schemaname = 'storage' and tablename = 'objects' and (
              coalesce(qual, '') || coalesce(with_check, '') ~ '''(playbooks|playbook-sources|brand-kit)''::text'
              or (cmd = 'DELETE' and qual ~ '''news''::text')))
      )
  loop
    select string_agg(quote_ident(r), ', ') into roles from unnest(p.roles) r;
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    stmt := format('create policy %I on %I.%I as %s for %s to %s', p.policyname, p.schemaname, p.tablename, p.permissive, p.cmd, roles);
    if p.qual is not null then
      stmt := stmt || ' using (' || regexp_replace(p.qual, '(public\.)?is_admin\(\)', 'public.is_content_admin()', 'g') || ')';
    end if;
    if p.with_check is not null then
      stmt := stmt || ' with check (' || regexp_replace(p.with_check, '(public\.)?is_admin\(\)', 'public.is_content_admin()', 'g') || ')';
    end if;
    execute stmt;
    raise notice 'restricted: %.% "%"', p.schemaname, p.tablename, p.policyname;
  end loop;
end $$;

update public.profiles set role = 'admin', content_scope = 'own'
where lower(email) = 'gabriela.traya@gmxgroup.com';

notify pgrst, 'reload schema';

commit;
