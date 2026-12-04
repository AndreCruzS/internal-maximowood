-- Direct superior required (4 Dec 2026) + presidents are partners.
--  • A "Presidente" / "President" is a partner (top row of the org chart), like "Sócio".
--    Saved levels 2 (C-level) on a president title move to 1.
--  • Nobody finishes the welcome questionnaire without their direct superior: complete_my_onboarding()
--    refuses when the person's main position is in a department and reports to no one. Leadership
--    (no department) may stay at the top: that's where the partners are.
--  • People who already signed in without one: my_superior_missing() sends them to /welcome/superior,
--    where set_my_superior() saves it (only while it's empty; after that an admin changes it).
--  • Rippling-managed people get their manager from Rippling, so they're never asked.

begin;

alter table public.positions disable trigger positions_guard;
update public.positions set level = 1 where level = 2 and title ~* '\mpresident[ea]?\M' and title !~* 'vice[- ]president';
alter table public.positions enable trigger positions_guard;

create or replace function public.my_superior_missing() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select pos.department_id is not null and pos.reports_to is null
    from public.people p
    join public.positions pos on pos.id = public.primary_position(p.id)
    where p.user_id = auth.uid() and p.rippling_id is null
  ), false)
$$;
grant execute on function public.my_superior_missing() to authenticated;
revoke execute on function public.my_superior_missing() from anon;

create or replace function public.set_my_superior(superior uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.my_person_id();
  mine uuid;
  theirs uuid;
begin
  if me is null then raise exception 'Link yourself to the org chart first'; end if;
  if superior is null or superior = me then raise exception 'Choose your direct superior'; end if;
  mine := public.primary_position(me);
  theirs := public.primary_position(superior);
  if mine is null or theirs is null then raise exception 'That person has no position in the org chart yet'; end if;
  if public.my_onboarded() and (select reports_to from public.positions where id = mine) is not null then
    raise exception 'Ask an admin to change your direct superior';
  end if;
  update public.positions set reports_to = theirs where id = mine;
  delete from public.team_relations where person_id = me and relation = 'superior';
  insert into public.team_relations (person_id, other_person_id, relation) values (me, superior, 'superior')
    on conflict (person_id, other_person_id) do update set relation = excluded.relation;
end $$;
grant execute on function public.set_my_superior(uuid) to authenticated;
revoke execute on function public.set_my_superior(uuid) from anon;

create or replace function public.complete_my_onboarding() returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_superior_missing() then
    raise exception 'Choose your direct superior before you finish';
  end if;
  update public.profiles set onboarded_at = now() where user_id = auth.uid();
end $$;
revoke execute on function public.complete_my_onboarding() from anon;

notify pgrst, 'reload schema';

commit;
