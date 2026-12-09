-- Ask Maia (9 Dec 2026): search every department's tools and documents (links), not only HR's,
-- so Maia can send people to the right tool ("I need to quote a customer" → the sales tools).
-- Still security_invoker: links with visibility = 'department' only reach people in that department (RLS).

begin;

create or replace view public.ask_maia_content with (security_invoker = on) as
  select 'faq'::text as kind, f.id, f.question as title, f.answer as body, f.language, f.department_id, null::text as url
    from public.faqs f
  union all
  select 'playbook', p.id, p.title,
         concat_ws(E'\n\n', nullif(p.summary, ''), nullif(p.body, ''),
           (select string_agg(concat_ws(': ', nullif(s->>'title', ''), nullif(s->>'body', '')), E'\n')
              from jsonb_array_elements(p.steps) s)),
         p.language, p.department_id, p.link_url
    from public.playbooks p
   where p.status = 'published'
  union all
  select 'knowledge', k.id, k.title, k.summary, null, k.department_id, k.url
    from public.knowledge_items k
  union all
  select 'link', l.id, l.title,
         concat_ws(E'\n', nullif(l.description, ''), 'Department: ' || coalesce(d.name, 'all departments'), 'Type: ' || l.kind),
         l.language, l.department_id, l.url
    from public.links l
    left join public.departments d on d.id = l.department_id;

grant select on public.ask_maia_content to authenticated;

commit;
