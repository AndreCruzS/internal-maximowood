-- One account per person (7 Dec 2026). A person can sign in with any of their company emails
-- (people.email + people.alt_emails). Sign-in (src/server/accounts.ts) switches the session to the
-- person's own account, and merge_accounts() moves anything the extra account owns onto it and deletes it.
-- Existing duplicates: Anna Miguel (anna.miguel@maximowood.com) and Leonardo Miguel
-- (leonardo.miguel@gmxgroup.com).

begin;

create or replace function public.merge_accounts(stray uuid, keep uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  fk record;
  r record;
  stray_email text;
  person uuid;
begin
  if stray is null or keep is null or stray = keep then raise exception 'Two different accounts are needed'; end if;
  if exists (select 1 from public.people where user_id = stray) then
    raise exception 'That account is linked to a person: unlink it first';
  end if;
  select lower(email) into stray_email from auth.users where id = stray;
  if not found then return; end if;

  -- Every public column that points at auth.users: move the rows; a row that would clash with one the
  -- kept account already has (one vote, one read…) is dropped.
  for fk in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.connamespace = 'public'::regnamespace
      and cardinality(c.conkey) = 1 and c.conrelid not in ('public.people'::regclass, 'public.profiles'::regclass)
  loop
    begin
      execute format('update %s set %I = $1 where %I = $2', fk.tbl, fk.col, fk.col) using keep, stray;
    exception when unique_violation then
      for r in execute format('select ctid from %s where %I = $1', fk.tbl, fk.col) using stray loop
        begin
          execute format('update %s set %I = $1 where ctid = $2', fk.tbl, fk.col) using keep, r.ctid;
        exception when unique_violation then
          execute format('delete from %s where ctid = $1', fk.tbl) using r.ctid;
        end;
      end loop;
    end;
  end loop;

  -- The email becomes one of the person's other emails.
  select id into person from public.people where user_id = keep;
  if person is not null and stray_email is not null then
    update public.people set alt_emails = array_append(alt_emails, stray_email)
    where id = person and lower(coalesce(email, '')) <> stray_email and not (stray_email = any(alt_emails));
  end if;

  delete from public.profiles where user_id = stray;
  delete from auth.users where id = stray;
end $$;
revoke execute on function public.merge_accounts(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_accounts(uuid, uuid) to service_role;

select public.merge_accounts(s.id, k.user_id)
from (values ('anna.miguel@maximowood.com', 'anna.miguel@gmxgroup.com'),
             ('leonardo.miguel@gmxgroup.com', 'leonardo.miguel@maximowood.com')) v(stray_email, keep_email)
join auth.users s on lower(s.email) = v.stray_email
join public.people k on lower(k.email) = v.keep_email and k.user_id is not null
where not exists (select 1 from public.people where user_id = s.id);

notify pgrst, 'reload schema';

commit;
