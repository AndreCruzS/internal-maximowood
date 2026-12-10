-- Ask Maia (10 Dec 2026): search what people already see on the intranet, not only links.
--  • Playbooks: drop the "published only" filter and let the playbooks policy decide, like the department page does:
--    drafts reach people in that department (and admins). The text says "draft" so Maia can say it's not final.
--  • Brand pages (brand_links): websites, landing pages, phones, social, addresses, hours. Everyone may read them.
--  • Trainings (training_modules): published ones, plus unpublished for training editors (their policy).
-- Still security_invoker: every row goes through the table's own policy, as the asking person.

begin;

create or replace view public.ask_maia_content with (security_invoker = on) as
  select 'faq'::text as kind, f.id, f.question as title, f.answer as body, f.language, f.department_id, null::text as url
    from public.faqs f
  union all
  select 'playbook', p.id, p.title,
         concat_ws(E'\n\n',
           case when p.status <> 'published' then 'Status: ' || p.status || ' (not final yet: still being written or reviewed)' end,
           nullif(p.summary, ''), nullif(p.body, ''),
           (select string_agg(concat_ws(': ', nullif(s->>'title', ''), nullif(s->>'body', '')), E'\n')
              from jsonb_array_elements(p.steps) s)),
         p.language, p.department_id, p.link_url
    from public.playbooks p
  union all
  select 'knowledge', k.id, k.title, k.summary, null, k.department_id, k.url
    from public.knowledge_items k
  union all
  select 'link', l.id, l.title,
         concat_ws(E'\n', nullif(l.description, ''), 'Department: ' || coalesce(d.name, 'all departments'), 'Type: ' || l.kind),
         l.language, l.department_id, l.url
    from public.links l
    left join public.departments d on d.id = l.department_id
  union all
  select 'brand', b.id,
         concat_ws(' · ', c.name, coalesce(nullif(b.label, ''), nullif(b.platform, ''), b.kind)),
         concat_ws(E'\n', 'Brand: ' || c.name, 'Type: ' || b.kind, nullif(b.platform, ''), nullif(b.label, ''), nullif(b.value, '')),
         null, null, '/brands/' || b.company_id
    from public.brand_links b
    join public.companies c on c.id = b.company_id
  union all
  select 'training', t.id, t.title,
         concat_ws(E'\n\n', 'Training' || coalesce(' for ' || dd.name, ''), nullif(t.summary, ''), nullif(t.body, '')),
         null, t.department_id, '/onboarding/learn/' || t.id
    from public.training_modules t
    left join public.departments dd on dd.id = t.department_id;

grant select on public.ask_maia_content to authenticated;

commit;
