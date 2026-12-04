-- Department tools (4 Dec 2026): departments add their own tools, and send us the ones that need intranet data.
--  1. Uploaded HTML tools: a single HTML file (e.g. made with Claude) that runs on the department page.
--     • links.html_path → the file in the private 'department-tools' bucket (folder = department id).
--       The link's url is the in-app page /departments/<dept>/tools/<id>, so links.url may now be an
--       in-app path (starting with one "/").
--     • The page serves the file sandboxed (its own opaque origin): it can't read anyone's session or
--       call the intranet as them. Editors of the department upload, replace and remove the files.
--     • tool_storage: what a tool saves (its localStorage), per person and tool, so it survives reloads
--       and follows the person to other computers. Only the person reads or writes their own.
--  2. Tool requests: a tool that needs intranet data (people, approvals, shared records, emails,
--     HubSpot, Ramp…) is requested through a guided form, with files (a prototype HTML, screenshots,
--     sample sheets). Admins work the queue from /tool-requests; the requester follows it there.
--     • Requesters edit their request while it's new or sent back; status, notes and the live link are
--       set by admins through /api/tool-requests (column grants keep them out of the app's reach).
--     • 'tool-requests' bucket (private): files under <request id>/; opened through signed links.

begin;

-- ── 1. Uploaded HTML tools ─────────────────────────────────────────────────────
alter table public.links drop constraint if exists links_url_check;
alter table public.links add constraint links_url_check check (url ~* '^https?://' or url ~ '^/[^/\\]');
alter table public.links add column if not exists html_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('department-tools', 'department-tools', false, 5242880, array['text/html'])
on conflict (id) do nothing;

drop policy if exists "department tools: editors read" on storage.objects;
create policy "department tools: editors read" on storage.objects for select to authenticated
  using (bucket_id = 'department-tools' and (public.can_manage((storage.foldername(name))[1]) or public.is_department_editor((storage.foldername(name))[1])));
drop policy if exists "department tools: editors upload" on storage.objects;
create policy "department tools: editors upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'department-tools' and (public.can_manage((storage.foldername(name))[1]) or public.is_department_editor((storage.foldername(name))[1])));
drop policy if exists "department tools: editors replace" on storage.objects;
create policy "department tools: editors replace" on storage.objects for update to authenticated
  using (bucket_id = 'department-tools' and (public.can_manage((storage.foldername(name))[1]) or public.is_department_editor((storage.foldername(name))[1])));
drop policy if exists "department tools: editors remove" on storage.objects;
create policy "department tools: editors remove" on storage.objects for delete to authenticated
  using (bucket_id = 'department-tools' and (public.can_manage((storage.foldername(name))[1]) or public.is_department_editor((storage.foldername(name))[1])));

create table if not exists public.tool_storage (
  link_id    uuid not null references public.links (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 1048576),
  updated_at timestamptz not null default now(),
  primary key (link_id, user_id)
);
alter table public.tool_storage enable row level security;
grant select, insert, update, delete on public.tool_storage to authenticated;
drop policy if exists "own tool data" on public.tool_storage;
create policy "own tool data" on public.tool_storage for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ── 2. Tool requests ───────────────────────────────────────────────────────────
create table if not exists public.tool_requests (
  id                  uuid primary key default gen_random_uuid(),
  department_id       text not null references public.departments (id),
  company_id          text references public.companies (id),
  requested_by        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  requester_person_id uuid references public.people (id) on delete set null,
  title               text not null check (length(btrim(title)) > 0),
  problem             text not null default '',   -- what it's for / how it's done today
  users               text not null default '',   -- who uses it
  frequency           text not null default '',   -- how often
  steps               text not null default '',   -- how it should work, step by step
  inputs              text not null default '',   -- what people put in
  outputs             text not null default '',   -- what comes out (records, emails, PDFs, numbers…)
  data_needs          text[] not null default '{}',
  approvals           text not null default '',   -- who approves what
  notifications       text not null default '',   -- who's told, when
  existing_links      text not null default '',   -- the sheets, forms or tools used today
  success             text not null default '',   -- how we'll know it works
  urgency             text not null default 'normal' check (urgency in ('low', 'normal', 'high')),
  due_date            date,
  prototype_link_id   uuid references public.links (id) on delete set null,  -- an uploaded HTML tool it starts from
  status              text not null default 'new' check (status in ('new', 'needs_info', 'accepted', 'building', 'live', 'declined')),
  admin_note          text not null default '',
  live_url            text check (live_url is null or live_url ~* '^https?://' or live_url ~ '^/[^/\\]'),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists tool_requests_status_idx on public.tool_requests (status, created_at desc);
create index if not exists tool_requests_department_idx on public.tool_requests (department_id);
drop trigger if exists tool_requests_updated_at on public.tool_requests;
create trigger tool_requests_updated_at before update on public.tool_requests for each row execute function public.set_updated_at();

alter table public.tool_requests enable row level security;
grant select, insert, delete on public.tool_requests to authenticated;
-- Requesters can only change what they wrote, and put it back to 'new' (resubmit). Admin fields go through the server.
grant update (title, problem, users, frequency, steps, inputs, outputs, data_needs, approvals, notifications,
              existing_links, success, urgency, due_date, department_id, company_id, prototype_link_id, status) on public.tool_requests to authenticated;

drop policy if exists "read tool requests" on public.tool_requests;
create policy "read tool requests" on public.tool_requests for select to authenticated
  using (requested_by = auth.uid() or public.is_admin() or public.can_manage(department_id) or public.is_department_editor(department_id));
drop policy if exists "request a tool" on public.tool_requests;
create policy "request a tool" on public.tool_requests for insert to authenticated
  with check (requested_by = auth.uid() and status = 'new');
drop policy if exists "edit my tool request" on public.tool_requests;
create policy "edit my tool request" on public.tool_requests for update to authenticated
  using (requested_by = auth.uid() and status in ('new', 'needs_info'))
  with check (requested_by = auth.uid() and status = 'new');
drop policy if exists "withdraw my tool request" on public.tool_requests;
create policy "withdraw my tool request" on public.tool_requests for delete to authenticated
  using (requested_by = auth.uid() and status = 'new');

create table if not exists public.tool_request_files (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references public.tool_requests (id) on delete cascade,
  path         text not null unique,
  file_name    text not null,
  size         bigint not null default 0,
  content_type text not null default '',
  uploaded_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists tool_request_files_request_idx on public.tool_request_files (request_id);
alter table public.tool_request_files enable row level security;
grant select, insert, delete on public.tool_request_files to authenticated;
-- Visible with the request (the subquery goes through the request's own rules).
drop policy if exists "read tool request files" on public.tool_request_files;
create policy "read tool request files" on public.tool_request_files for select to authenticated
  using (exists (select 1 from public.tool_requests r where r.id = request_id));
drop policy if exists "attach tool request files" on public.tool_request_files;
create policy "attach tool request files" on public.tool_request_files for insert to authenticated
  with check (uploaded_by = auth.uid() and exists (
    select 1 from public.tool_requests r where r.id = request_id and r.requested_by = auth.uid() and r.status in ('new', 'needs_info')));
drop policy if exists "remove tool request files" on public.tool_request_files;
create policy "remove tool request files" on public.tool_request_files for delete to authenticated
  using (uploaded_by = auth.uid() and exists (
    select 1 from public.tool_requests r where r.id = request_id and r.requested_by = auth.uid() and r.status in ('new', 'needs_info')));

insert into storage.buckets (id, name, public, file_size_limit)
values ('tool-requests', 'tool-requests', false, 26214400)
on conflict (id) do nothing;

-- Uploads only into your own open request's folder; files are opened through the server (signed links).
drop policy if exists "tool requests: requester uploads" on storage.objects;
create policy "tool requests: requester uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'tool-requests' and exists (
    select 1 from public.tool_requests r
    where r.id::text = (storage.foldername(name))[1] and r.requested_by = auth.uid() and r.status in ('new', 'needs_info')));
drop policy if exists "tool requests: requester removes" on storage.objects;
create policy "tool requests: requester removes" on storage.objects for delete to authenticated
  using (bucket_id = 'tool-requests' and owner = auth.uid());

-- ── Emails ────────────────────────────────────────────────────────────────────
alter table public.email_log drop constraint if exists email_log_kind_check;
alter table public.email_log add constraint email_log_kind_check
  check (kind in ('new_hire', 'offboarding', 'travel_submitted', 'travel_status', 'referral_submitted', 'referral_status',
                  'time_off_request', 'time_off_decision',
                  'vendor_submitted', 'vendor_approval', 'vendor_decision', 'vendor_registered',
                  'vendor_review_due', 'vendor_suspended',
                  'login_code',
                  'tool_request_submitted', 'tool_request_status'));

notify pgrst, 'reload schema';

commit;
