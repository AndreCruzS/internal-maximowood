-- Every FAQ in every language (8 Dec 2026). When someone saves a question in one language, Claude writes the
-- other versions (pt/en/es) under the same translation_key; a nightly job fills in any that are still missing.
--   * faqs.auto_translated: this version was written by Claude. Editing the original updates it again;
--     once a person edits it, it's theirs and is never overwritten.
-- Every FAQ gets a translation_key (its own id when it has none) so its versions can be found.

begin;

alter table public.faqs add column if not exists auto_translated boolean not null default false;

update public.faqs set translation_key = 'faq.' || id where translation_key is null;

commit;
