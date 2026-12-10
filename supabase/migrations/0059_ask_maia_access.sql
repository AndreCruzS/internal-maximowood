-- Ask Maia follows the intranet's access rules (9 Dec 2026).
-- Maia already searches only what the person can open (security_invoker view, 0057/0058). This adds what it needs
-- to explain a tool the person CAN'T open and how to get access, without opening it:
--  • ask_maia_restricted_tools(q): department-only TOOLS (web apps, forms, uploaded HTML tools) of departments the
--    person isn't in. Title, description and department only: never the URL or the file. Documents (docs, sheets,
--    folders, PDFs…) are left out on purpose: even a title can be confidential.
--  • ask_maia_my_manager(): the person's direct superior (their main position's reports_to), as in the org chart.
--  • ask_maia_department_head(dept): the most senior active person in a department (org-chart seniority,
--    position_level from 0047), the one to approve access.
-- Names and titles are already visible to every signed-in person in the org chart. Access itself is unchanged:
-- it's still granted by being in the department or by HR/admins adding it to profiles.access_departments.

begin;

create or replace function public.ask_maia_my_manager()
returns table (full_name text, title text)
language sql stable security definer set search_path = public as $$
  select boss.full_name, mgr.title
    from public.positions mine
    join public.positions mgr on mgr.id = mine.reports_to
    join public.people boss on boss.id = mgr.person_id and boss.active
   where auth.uid() is not null
     and mine.id = public.primary_position(public.my_person_id())
   limit 1
$$;

create or replace function public.ask_maia_department_head(dept text)
returns table (full_name text, title text)
language sql stable security definer set search_path = public as $$
  select p.full_name, pos.title
    from public.positions pos
    join public.people p on p.id = pos.person_id and p.active
   where auth.uid() is not null and pos.department_id = dept
   order by public.position_level(pos.title, pos.level), pos.sort, p.full_name
   limit 1
$$;

create or replace function public.ask_maia_restricted_tools(q text, max_results int default 5)
returns table (id uuid, title text, description text, department_id text, department_name text,
               head_name text, head_title text)
language sql stable security definer set search_path = public as $$
  with query as (
    select to_tsquery('simple', string_agg(quote_literal(w) || ':*', ' | ')) as tsq
      from unnest(regexp_split_to_array(lower(coalesce(q, '')), '[[:space:][:punct:]]+')) as w
     where length(w) >= 2
  )
  select l.id, l.title, l.description, l.department_id, d.name, h.full_name, h.title
    from public.links l
    join public.departments d on d.id = l.department_id
    cross join query
    left join lateral public.ask_maia_department_head(l.department_id) h on true
   where auth.uid() is not null
     and query.tsq is not null
     and l.visibility = 'department'
     and (l.kind in ('web_app', 'form') or l.html_path is not null)
     -- only what the person can NOT open (same test as the links policy)
     and not (l.department_id = any (public.my_departments()) or public.can_manage(l.department_id))
     and to_tsvector('simple', l.title || ' ' || l.description || ' ' || d.name) @@ query.tsq
   order by ts_rank(to_tsvector('simple', l.title || ' ' || l.description || ' ' || d.name), query.tsq) desc
   limit least(greatest(coalesce(max_results, 5), 1), 8)
$$;

revoke all on function public.ask_maia_my_manager() from public, anon;
revoke all on function public.ask_maia_department_head(text) from public, anon;
revoke all on function public.ask_maia_restricted_tools(text, int) from public, anon;
grant execute on function public.ask_maia_my_manager() to authenticated;
grant execute on function public.ask_maia_department_head(text) to authenticated;
grant execute on function public.ask_maia_restricted_tools(text, int) to authenticated;

notify pgrst, 'reload schema';

commit;
