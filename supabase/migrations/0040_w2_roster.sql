-- Keep HR's W2 list (0039) so people who join the intranet later get set up automatically.
--   * Only an EXACT name match counts (same words; case and accents ignored), and only when exactly
--     one list entry and one active person share that name. No partial / first+last guessing:
--     anyone else is set by HR on the Access page.
--   * On match: employment_type w2, team US, payroll entity, and the GMX office or Lumber Plus
--     store holiday calendar.
--   * Runs when a person is added (Google sign-in or HR) or their name changes.

begin;

create table if not exists public.hr_w2_roster (
  name       text primary key check (length(btrim(name)) > 0),
  entity     text not null check (entity in ('GMX Holding LLC', 'Lumber Plus Enterprises LLC', 'Lumber Plus Company LLC')),
  person_id  uuid references public.people (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.hr_w2_roster enable row level security;
grant select, insert, update, delete on public.hr_w2_roster to authenticated;
drop policy if exists "hr manages w2 roster" on public.hr_w2_roster;
create policy "hr manages w2 roster" on public.hr_w2_roster for all to authenticated
  using (public.is_hr_editor()) with check (public.is_hr_editor());

-- "José  da Silva" → "jose da silva"
create or replace function public.name_key(t text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(translate(lower(btrim(coalesce(t, ''))),
    'áàâãäåéèêëíìîïóòôõöúùûüçñý', 'aaaaaaeeeeiiiiooooouuuucny'), '\s+', ' ', 'g')
$$;

insert into public.hr_w2_roster (name, entity) values
  ('Alexandre Escobar dos Santos Mattos', 'Lumber Plus Enterprises LLC'),
  ('Amanda Wong Sanchez', 'Lumber Plus Enterprises LLC'),
  ('Ana Luiza Caovilla', 'GMX Holding LLC'),
  ('Anelise Rambo', 'GMX Holding LLC'),
  ('Ariana Fernanda Pacheco Cabrera', 'Lumber Plus Enterprises LLC'),
  ('Brian Sheldon', 'GMX Holding LLC'),
  ('Carlos Olazabal', 'Lumber Plus Enterprises LLC'),
  ('Cesar Torres', 'Lumber Plus Enterprises LLC'),
  ('Dalila Januario', 'Lumber Plus Enterprises LLC'),
  ('David Fleitas', 'GMX Holding LLC'),
  ('Eduardo Francisco Martinez Cadalso', 'Lumber Plus Enterprises LLC'),
  ('Enzo David De Carvalho', 'GMX Holding LLC'),
  ('Gabriela Chacon Cuesta', 'Lumber Plus Enterprises LLC'),
  ('Gabriela de Sousa Esturilho', 'GMX Holding LLC'),
  ('Gabriela Fleitas Arango', 'GMX Holding LLC'),
  ('Ghiomar Riedel', 'Lumber Plus Enterprises LLC'),
  ('Humberto Hernandez', 'Lumber Plus Enterprises LLC'),
  ('Islay Leon Hernandez', 'Lumber Plus Enterprises LLC'),
  ('Jessica Marcon', 'Lumber Plus Enterprises LLC'),
  ('Jose Padron', 'Lumber Plus Enterprises LLC'),
  ('Juan Lopez', 'Lumber Plus Enterprises LLC'),
  ('Julio Miranda Reyes', 'Lumber Plus Enterprises LLC'),
  ('Keicyane Teixeira', 'Lumber Plus Enterprises LLC'),
  ('Lazaro Ponce', 'Lumber Plus Enterprises LLC'),
  ('Lazaro Rivero', 'Lumber Plus Enterprises LLC'),
  ('Leonardo Rivero Sardinas', 'Lumber Plus Enterprises LLC'),
  ('Luis Daniel Chacon', 'Lumber Plus Enterprises LLC'),
  ('Luis Rojas', 'Lumber Plus Enterprises LLC'),
  ('Magdiel Acosta', 'GMX Holding LLC'),
  ('Manuel A Olazabal Oliva', 'Lumber Plus Enterprises LLC'),
  ('Matthew LaFrance', 'Lumber Plus Enterprises LLC'),
  ('Paulo Renelli Neto', 'GMX Holding LLC'),
  ('Reinaldo Perez Perdomo', 'Lumber Plus Enterprises LLC'),
  ('Romulo Duran Bastidas', 'Lumber Plus Enterprises LLC'),
  ('Sabrina Correa', 'Lumber Plus Company LLC'),
  ('Sidar Eleazar Ruiz Ruiz', 'Lumber Plus Enterprises LLC'),
  ('Theodor Rozenberg', 'GMX Holding LLC'),
  ('Thiago Stoianov de Lima', 'GMX Holding LLC'),
  ('Victor Gonzalez', 'GMX Holding LLC'),
  ('Yosiel Mojarena Baez', 'Lumber Plus Enterprises LLC')
on conflict (name) do nothing;

-- Link the two exact matches 0039 already set up.
update public.hr_w2_roster r set person_id = p.id
from public.people p
where r.person_id is null and p.active and public.name_key(p.full_name) = public.name_key(r.name)
  and (select count(*) from public.people q where q.active and public.name_key(q.full_name) = public.name_key(r.name)) = 1;

-- Confirmed by Anna (13 Nov 2026): "Paulo Renelli" (paulo.renelli@gmxgroup.us) is "Paulo Renelli Neto".
update public.hr_w2_roster r set person_id = p.id
from public.people p
where r.name = 'Paulo Renelli Neto' and r.person_id is null and p.active
  and public.name_key(p.full_name) = 'paulo renelli' and lower(p.email) = 'paulo.renelli@gmxgroup.us';
update public.people p set employment_type = 'w2', work_country = 'US', legal_entity = 'GMX Holding LLC', holiday_calendar = 'gmx-us'
from public.hr_w2_roster r where r.name = 'Paulo Renelli Neto' and r.person_id = p.id;

-- The HR-fields guard lets this automatic setup through (flag set only inside apply_w2_roster).
create or replace function public.people_hr_fields_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() or current_setting('app.w2_roster', true) = 'on' then
    if new.alt_emails is distinct from old.alt_emails then
      new.alt_emails := coalesce((select array_agg(distinct e) from (
        select lower(btrim(x)) as e from unnest(new.alt_emails) x
      ) s where e <> '' and e is distinct from lower(new.email)), '{}');
    end if;
    return new;
  end if;
  if (new.employment_type, new.legal_entity, new.alt_emails, new.holiday_calendar, new.work_country)
     is distinct from (old.employment_type, old.legal_entity, old.alt_emails, old.holiday_calendar, old.work_country) then
    raise exception 'Employment type, legal entity, other emails, holiday calendar and team are set by HR.';
  end if;
  return new;
end;
$$;

create or replace function public.apply_w2_roster() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.hr_w2_roster;
begin
  if not new.active then return null; end if;
  -- Exactly one unlinked list entry with this exact name, and no other active person with it.
  select * into r from public.hr_w2_roster x
   where x.person_id is null and public.name_key(x.name) = public.name_key(new.full_name);
  if not found or (select count(*) from public.hr_w2_roster x where x.person_id is null and public.name_key(x.name) = public.name_key(new.full_name)) <> 1 then
    return null;
  end if;
  if (select count(*) from public.people q where q.active and public.name_key(q.full_name) = public.name_key(new.full_name)) <> 1 then
    return null;
  end if;
  perform set_config('app.w2_roster', 'on', true);
  update public.people set
    employment_type  = 'w2',
    work_country     = 'US',
    legal_entity     = r.entity,
    holiday_calendar = case when r.entity like 'GMX%' then 'gmx-us' else 'lumberplus-us' end
  where id = new.id;
  perform set_config('app.w2_roster', 'off', true);
  update public.hr_w2_roster set person_id = new.id where name = r.name;
  return null;
end;
$$;
revoke execute on function public.apply_w2_roster() from public, anon, authenticated;

drop trigger if exists people_apply_w2_roster on public.people;
create trigger people_apply_w2_roster after insert or update of full_name, active on public.people
  for each row execute function public.apply_w2_roster();

notify pgrst, 'reload schema';

commit;
