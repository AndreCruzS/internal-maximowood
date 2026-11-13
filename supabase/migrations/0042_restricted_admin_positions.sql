-- Restricted admins (0041) manage the department(s) they're on: their org-chart position(s) or their
-- profile department (in_department). Leaders are unchanged (profile department).

begin;

create or replace function public.can_manage(dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_content_admin()
      or (public.my_role() = 'leader' and dept is not null and dept = public.my_department())
      or (public.my_role() = 'admin' and public.in_department(dept))
$$;

notify pgrst, 'reload schema';

commit;
