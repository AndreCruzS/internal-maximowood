-- Feedback (11 Dec 2026): anyone can tell the intranet team that something is broken or could be better.
--  • feedback: one report (a problem, an idea, or anything else), the page it's about, and the team's status and reply.
--  • feedback_files: screenshots and files sent with it, in the private 'feedback' bucket (opened through the server).
-- People see only their own reports. Intranet admins (INTRANET_ADMIN_EMAILS) read and update everything through the
-- server with the service role, like tool requests.

begin;

create table if not exists public.feedback (
  id                  uuid primary key default gen_random_uuid(),
  kind                text not null default 'problem' check (kind in ('problem', 'idea', 'other')),
  title               text not null check (length(btrim(title)) > 0),
  details             text not null default '',
  page                text not null default '',   -- the intranet page it's about (a path like /travel), if any
  user_agent          text not null default '',   -- browser and device, for problems
  submitted_by        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  submitter_person_id uuid references public.people (id) on delete set null,
  status              text not null default 'new' check (status in ('new', 'in_progress', 'done', 'wont_do')),
  admin_note          text not null default '',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists feedback_status_idx on public.feedback (status, created_at desc);
create index if not exists feedback_submitted_by_idx on public.feedback (submitted_by);
drop trigger if exists feedback_updated_at on public.feedback;
create trigger feedback_updated_at before update on public.feedback for each row execute function public.set_updated_at();

alter table public.feedback enable row level security;
grant select, insert, delete on public.feedback to authenticated;

drop policy if exists "read my feedback" on public.feedback;
create policy "read my feedback" on public.feedback for select to authenticated
  using (submitted_by = auth.uid());
drop policy if exists "send feedback" on public.feedback;
create policy "send feedback" on public.feedback for insert to authenticated
  with check (submitted_by = auth.uid() and status = 'new' and admin_note = '');
drop policy if exists "withdraw my feedback" on public.feedback;
create policy "withdraw my feedback" on public.feedback for delete to authenticated
  using (submitted_by = auth.uid() and status = 'new');

create table if not exists public.feedback_files (
  id           uuid primary key default gen_random_uuid(),
  feedback_id  uuid not null references public.feedback (id) on delete cascade,
  path         text not null unique,
  file_name    text not null,
  size         bigint not null default 0,
  content_type text not null default '',
  uploaded_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists feedback_files_feedback_idx on public.feedback_files (feedback_id);
alter table public.feedback_files enable row level security;
grant select, insert on public.feedback_files to authenticated;
-- Visible with the report (the subquery goes through the report's own rules).
drop policy if exists "read feedback files" on public.feedback_files;
create policy "read feedback files" on public.feedback_files for select to authenticated
  using (exists (select 1 from public.feedback f where f.id = feedback_id));
drop policy if exists "attach feedback files" on public.feedback_files;
create policy "attach feedback files" on public.feedback_files for insert to authenticated
  with check (uploaded_by = auth.uid() and exists (
    select 1 from public.feedback f where f.id = feedback_id and f.submitted_by = auth.uid() and f.status = 'new'));

insert into storage.buckets (id, name, public, file_size_limit)
values ('feedback', 'feedback', false, 10485760)
on conflict (id) do nothing;

-- Uploads only into your own new report's folder; files are opened through the server (signed links).
drop policy if exists "feedback: submitter uploads" on storage.objects;
create policy "feedback: submitter uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback' and exists (
    select 1 from public.feedback f
    where f.id::text = (storage.foldername(name))[1] and f.submitted_by = auth.uid() and f.status = 'new'));
drop policy if exists "feedback: submitter removes" on storage.objects;
create policy "feedback: submitter removes" on storage.objects for delete to authenticated
  using (bucket_id = 'feedback' and owner = auth.uid());

-- ── Emails ────────────────────────────────────────────────────────────────────
alter table public.email_log drop constraint if exists email_log_kind_check;
alter table public.email_log add constraint email_log_kind_check
  check (kind in ('new_hire', 'offboarding', 'travel_submitted', 'travel_status', 'referral_submitted', 'referral_status',
                  'time_off_request', 'time_off_decision',
                  'vendor_submitted', 'vendor_approval', 'vendor_decision', 'vendor_registered',
                  'vendor_review_due', 'vendor_suspended',
                  'login_code',
                  'tool_request_submitted', 'tool_request_status',
                  'feedback_submitted', 'feedback_status'));

notify pgrst, 'reload schema';

commit;
