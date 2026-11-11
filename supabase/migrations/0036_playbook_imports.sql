-- Import playbooks from documents: a PDF someone uploads, or a file in a shared Google Drive folder.
-- Claude reads the document and fills in the playbook template; the result is saved as a draft for the team to review.
--   * playbook-sources bucket: the original PDFs (private; folder = department id, same rule as playbook images).
--   * playbooks.source_*: where an imported playbook came from, so the original stays one click away and
--     the same Drive file isn't imported twice.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('playbook-sources', 'playbook-sources', false, 31457280, array['application/pdf'])
on conflict (id) do nothing;

create policy "playbook sources: read" on storage.objects for select to authenticated
  using (bucket_id = 'playbook-sources');
create policy "playbook sources: team uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'playbook-sources' and (public.in_department((storage.foldername(name))[1]) or public.is_admin()));
create policy "playbook sources: team removes" on storage.objects for delete to authenticated
  using (bucket_id = 'playbook-sources' and (public.in_department((storage.foldername(name))[1]) or public.is_admin()));

alter table public.playbooks
  add column if not exists source_kind text check (source_kind in ('pdf', 'drive')),
  add column if not exists source_ref  text,   -- pdf: path in playbook-sources; drive: the Drive file id
  add column if not exists source_name text,   -- original file name
  add column if not exists source_url  text check (source_url is null or source_url ~* '^https?://');  -- drive: link to the file

create unique index if not exists playbooks_drive_source_idx
  on public.playbooks (department_id, source_ref) where source_kind = 'drive';

commit;
