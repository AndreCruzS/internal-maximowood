-- Inventory → Arrivals: the loads we bought that are on their way, from logistics' weekly "Updated Positions"
-- sheet (sent on Fridays). Each upload is a full snapshot; the newest one is what the Inventory page shows,
-- and the one before it is what "new", "ETA moved" and "no longer listed" are measured against.
--   * arrival_uploads: one row per sheet (week, file name, who uploaded it, from where).
--   * arrival_loads:   the sheet's rows, one per load.
-- Everyone signed in can read. Writes go through /api/inventory/arrivals with the service role, after the
-- route checks the uploader is in Logistics or Operations (or an admin); there are no write policies.

begin;

create table if not exists public.arrival_uploads (
  id               uuid primary key default gen_random_uuid(),
  week             int check (week between 1 and 53),
  title            text not null default '' check (length(title) <= 300),
  file_name        text not null check (length(file_name) <= 300),
  source           text not null default 'upload' check (source in ('upload', 'email')),
  uploaded_by      uuid references auth.users (id) on delete set null,
  uploaded_by_name text not null default '' check (length(uploaded_by_name) <= 200),
  load_count       int not null check (load_count >= 0),
  created_at       timestamptz not null default now()
);
create index if not exists arrival_uploads_created_idx on public.arrival_uploads (created_at desc);

create table if not exists public.arrival_loads (
  id           uuid primary key default gen_random_uuid(),
  upload_id    uuid not null references public.arrival_uploads (id) on delete cascade,
  line         int not null,
  load_key     text not null,
  specie       text not null,
  wood_type    text not null default '',
  profile      text not null default '',
  measure      text not null default '',
  nominal_size text not null default '',
  m3           numeric,
  containers   numeric,
  reference    text not null default '',
  directed_to  text not null default '',
  for_stock    boolean not null,
  destination  text not null default '',
  etd          date,
  etd_text     text,
  eta          date,
  eta_text     text,
  eta_approx   boolean not null default false,
  status       text not null default '',
  status_key   text not null default 'other' check (status_key in ('on_the_way', 'released', 'awaiting_booking', 'on_hold', 'other')),
  est_lf       numeric,
  unique (upload_id, load_key)
);
create index if not exists arrival_loads_upload_idx on public.arrival_loads (upload_id, eta);

alter table public.arrival_uploads enable row level security;
alter table public.arrival_loads enable row level security;

create policy "read arrival uploads" on public.arrival_uploads for select to authenticated using (true);
create policy "read arrival loads" on public.arrival_loads for select to authenticated using (true);

commit;
