-- Ask Maia (9 Dec 2026): the intranet's AI assistant for HR, policies and "how do I…" questions
-- (brief 2.7, "Ask HR"). It answers ONLY from published intranet content the asking person may read.
--
--  * ask_maia_content: one view over FAQs, published playbooks, knowledge items and HR links.
--    security_invoker = on, so every read goes through the tables' own RLS as the signed-in person:
--    Maia can never quote a department-only playbook to someone outside that department.
--  * ask_maia_search(q): full-text search over that view, best matches first (also as the person).
--  * Conversations are NOT stored. Only:
--      assistant_unanswered: questions Maia couldn't answer (no user id), so HR can fill the gaps;
--      assistant_usage:      questions per person per day, for the daily limit and usage counts.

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
  select 'link', l.id, l.title, l.description, l.language, l.department_id, l.url
    from public.links l
   where l.department_id = 'hr';

grant select on public.ask_maia_content to authenticated;

-- Words of the question, any of them, prefix match ("férias" also finds "férias,"; "benefit" finds "benefits").
-- Runs as the caller (security invoker), so RLS applies.
create or replace function public.ask_maia_search(q text, max_results int default 8)
returns table (kind text, id uuid, title text, snippet text, language text, department_id text, url text, rank real)
language sql stable security invoker set search_path = public as $$
  with query as (
    select to_tsquery('simple', string_agg(quote_literal(w) || ':*', ' | ')) as tsq
      from unnest(regexp_split_to_array(lower(coalesce(q, '')), '[[:space:][:punct:]]+')) as w
     where length(w) >= 2
  )
  select c.kind, c.id, c.title, left(coalesce(c.body, ''), 1200), c.language, c.department_id, c.url,
         ts_rank(to_tsvector('simple', c.title || ' ' || coalesce(c.body, '')), query.tsq)
    from public.ask_maia_content c, query
   where query.tsq is not null
     and to_tsvector('simple', c.title || ' ' || coalesce(c.body, '')) @@ query.tsq
   order by 8 desc
   limit least(greatest(coalesce(max_results, 8), 1), 12)
$$;

revoke all on function public.ask_maia_search(text, int) from public;
grant execute on function public.ask_maia_search(text, int) to authenticated;

-- Questions Maia couldn't answer from intranet content. No user id: HR sees the gap, not who asked.
create table public.assistant_unanswered (
  id         uuid primary key default gen_random_uuid(),
  question   text not null check (length(btrim(question)) between 1 and 2000),
  language   text check (language in ('en', 'es', 'pt')),
  created_at timestamptz not null default now()
);
create index assistant_unanswered_created_idx on public.assistant_unanswered (created_at desc);

alter table public.assistant_unanswered enable row level security;
grant insert on public.assistant_unanswered to authenticated;
grant select, delete on public.assistant_unanswered to authenticated;
create policy "log unanswered" on public.assistant_unanswered for insert to authenticated with check (true);
create policy "hr reads unanswered" on public.assistant_unanswered for select to authenticated
  using (public.in_department('hr') or public.is_admin());
create policy "hr clears unanswered" on public.assistant_unanswered for delete to authenticated
  using (public.in_department('hr') or public.is_admin());

-- Questions per person per day (São Paulo date). Written only through ask_maia_take_question().
create table public.assistant_usage (
  day       date not null,
  user_id   uuid not null references auth.users (id) on delete cascade,
  questions int  not null default 0,
  primary key (day, user_id)
);

alter table public.assistant_usage enable row level security;
grant select on public.assistant_usage to authenticated;
create policy "admins read usage" on public.assistant_usage for select to authenticated
  using (public.is_admin() or public.in_department('hr'));

-- Counts one question for the caller and says whether it is within today's limit.
create or replace function public.ask_maia_take_question(daily_limit int)
returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then return false; end if;
  insert into public.assistant_usage as u (day, user_id, questions)
       values ((now() at time zone 'America/Sao_Paulo')::date, auth.uid(), 1)
  on conflict (day, user_id) do update set questions = u.questions + 1
  returning u.questions into n;
  return n <= greatest(coalesce(daily_limit, 40), 1);
end
$$;

revoke all on function public.ask_maia_take_question(int) from public;
grant execute on function public.ask_maia_take_question(int) to authenticated;

commit;
