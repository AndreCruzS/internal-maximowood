-- Playbook import also reads Word (.docx) files and images (PNG, JPG, WebP), not only PDFs.
-- Uploads are now recorded as source_kind 'upload' ('pdf' stays valid for the ones imported before).

begin;

update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png', 'image/jpeg', 'image/webp'
]
where id = 'playbook-sources';

alter table public.playbooks drop constraint if exists playbooks_source_kind_check;
alter table public.playbooks add constraint playbooks_source_kind_check check (source_kind in ('upload', 'pdf', 'drive'));

commit;
