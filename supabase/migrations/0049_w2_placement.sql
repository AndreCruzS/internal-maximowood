-- W2 people placed from the HR sheet "W2 de Funcionários 2023" (sector + who they respond to), 7 Dec 2026.
--  • The 37 placeholder positions from 0048 get a department, team, the sector as title and their
--    direct superior, and stop being placeholders. Each person can fix the title in the welcome
--    questionnaire.
--  • "Guto/Giovani/João" (shared) → Joao Augusto Fugiwara. Brian Sheldon (no superior yet) → Guto.
--  • Already placed people keep what they set (Victor Gonzalez says Marcelo; the sheet says Anna).

begin;

create temporary table w2_place (name text, department_id text, team text, title text, boss text) on commit drop;
insert into w2_place values
  ('Alexandre Escobar dos Santos Mattos', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Amanda Wong Sanchez', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Ana Luiza Caovilla', 'marketing', 'PR', 'PR', 'Joao Augusto Fugiwara'),
  ('Anelise Rambo', 'hr', 'Recursos Humanos', 'HR', 'Joao Augusto Fugiwara'),
  ('Ariana Fernanda Pacheco Cabrera', 'operations', 'Operações', 'Operations', 'Alexandra Perraro'),
  ('Carlos Olazabal', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Cesar Torres', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Dalila Januario', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('David Fleitas', 'operations', 'Operações', 'Operations', 'Giovani Miguel'),
  ('Eduardo Francisco Martinez Cadalso', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Enzo David De Carvalho', 'operations', 'Builder Express', 'Operations - Builder Express', 'Theodor Rozenberg'),
  ('Gabriela Chacon Cuesta', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Gabriela de Sousa Esturilho', 'operations', 'Operações', 'Operations', 'Alexandra Perraro'),
  ('Gabriela Fleitas Arango', null, 'Liderança', 'Personal Assistant', 'Giovani Miguel'),
  ('Ghiomar Riedel', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Humberto Hernandez', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Islay Leon Hernandez', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Jessica Marcon', 'operations', 'Operações', 'Operations', 'Alexandra Perraro'),
  ('Jose Padron', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Juan Lopez', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Julio Miranda Reyes', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Keicyane Teixeira', null, 'Architectural', 'Architectural', 'Joao Augusto Fugiwara'),
  ('Lazaro Ponce', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Lazaro Rivero', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Leonardo Rivero Sardinas', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Luis Daniel Chacon', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Luis Rojas', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Magdiel Acosta', 'finance', 'Financeiro', 'Accounting', 'Paulo Renelli'),
  ('Manuel A Olazabal Oliva', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Matthew LaFrance', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Reinaldo Perez Perdomo', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Romulo Duran Bastidas', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Sabrina Correa', 'commercial', 'Lumber Plus', 'General Manager - Lumber Plus', 'Joao Augusto Fugiwara'),
  ('Sidar Eleazar Ruiz Ruiz', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa'),
  ('Theodor Rozenberg', 'operations', 'Builder Express', 'Operations - Builder Express', 'Joao Costa'),
  ('Thiago Stoianov de Lima', 'logistics', 'Logística', 'Logistics', 'Joao Costa'),
  ('Yosiel Mojarena Baez', 'commercial', 'Lumber Plus', 'Sales - Lumber Plus', 'Sabrina Correa')
;

-- Every name and superior must match exactly one person.
do $$
declare bad text;
begin
  select string_agg(n, ', ') into bad from (
    select w.name n from w2_place w where (select count(*) from public.people p where p.active and public.name_key(p.full_name) = public.name_key(w.name)) <> 1
    union
    select w.boss from w2_place w where (select count(*) from public.people p where p.active and public.name_key(p.full_name) = public.name_key(w.boss)) <> 1
  ) x;
  if bad is not null then raise exception 'Not matched to exactly one person: %', bad; end if;
end $$;

update public.positions pos
set title = w.title, department_id = w.department_id, team = w.team, placeholder = false,
    reports_to = public.primary_position(b.id)
from w2_place w
join public.people p on p.active and public.name_key(p.full_name) = public.name_key(w.name)
join public.people b on b.active and public.name_key(b.full_name) = public.name_key(w.boss)
where pos.person_id = p.id and pos.placeholder;

-- Brian Sheldon → Joao Augusto Fugiwara, when he has no superior.
update public.positions pos set reports_to = public.primary_position(b.id)
from public.people p, public.people b
where p.full_name = 'Brian Sheldon' and b.full_name = 'Joao Augusto Fugiwara'
  and pos.id = public.primary_position(p.id) and pos.reports_to is null;

commit;
