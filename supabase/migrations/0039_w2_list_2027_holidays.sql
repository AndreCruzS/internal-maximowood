-- HR's W2 list (US, 13 Nov 2026) and the 2027 US holiday calendars.
--   * Everyone on the W2 list is on the US team, W2, with their payroll entity, and follows their
--     company's holiday calendar: GMX Holding → GMX office (gmx-us); Lumber Plus → store (lumberplus-us).
--     The US team then sees only that calendar's holidays (Calendar, home page, Holidays page).
--   * Names are matched case-insensitively, then by first + last name when that's unique; the apply
--     script lists anyone it couldn't find so HR can set them on the Access page.
--   * 2027 handbook (GMX + Lumber Plus): New Year's, Memorial, Independence (Sun → Mon 5 Jul), Labor,
--     Thanksgiving, Black Friday & Saturday, Christmas (Sat → Fri 24 Dec). No Christmas Eve / New
--     Year's Eve in 2027. (2026 rows from 0021 already match the 2026 memos.)

begin;

insert into public.office_holidays (calendar, day, name, kind, opens, closes, note)
select c.cal, h.day::date, h.name, 'closed', null, null, h.note
from (values ('gmx-us'), ('lumberplus-us')) c(cal)
cross join (values
  ('2027-01-01', 'New Year''s Day', ''),
  ('2027-05-31', 'Memorial Day', ''),
  ('2027-07-05', 'Independence Day (observed)', 'Sunday holiday observed on Monday'),
  ('2027-09-06', 'Labor Day', ''),
  ('2027-11-25', 'Thanksgiving Day', ''),
  ('2027-11-26', 'Black Friday', ''),
  ('2027-11-27', 'Black Friday Saturday', ''),
  ('2027-12-24', 'Christmas Day (observed)', 'Saturday holiday observed on Friday')
) h(day, name, note)
on conflict (calendar, day) do update set name = excluded.name, kind = excluded.kind, opens = null, closes = null, note = excluded.note;

create temp table w2_list (name text, entity text) on commit drop;
insert into w2_list values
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
  ('Yosiel Mojarena Baez', 'Lumber Plus Enterprises LLC');

-- Exact name first; otherwise first + last word, only when exactly one active person matches.
create temp table w2_match on commit drop as
with norm as (
  select p.id, lower(btrim(p.full_name)) as full, split_part(lower(btrim(p.full_name)), ' ', 1) as first,
         regexp_replace(lower(btrim(p.full_name)), '^.* ', '') as last
  from public.people p where p.active
), cand as (
  select w.name, w.entity, n.id, 1 as rank from w2_list w join norm n on n.full = lower(w.name)
  union all
  select w.name, w.entity, n.id, 2 from w2_list w join norm n
    on n.first = split_part(lower(w.name), ' ', 1) and n.last = regexp_replace(lower(w.name), '^.* ', '')
)
select distinct on (name) name, entity, id from (
  select c.*, count(*) over (partition by c.name, c.rank) as n from cand c
) x where n = 1 order by name, rank;

update public.people p set
  employment_type  = 'w2',
  work_country     = 'US',
  legal_entity     = m.entity,
  holiday_calendar = case when m.entity like 'GMX%' then 'gmx-us' else 'lumberplus-us' end
from w2_match m where p.id = m.id;

-- For the apply script's report.
create temp table w2_report on commit preserve rows as
select w.name, m.id is not null as matched from w2_list w left join w2_match m using (name);

notify pgrst, 'reload schema';

commit;
