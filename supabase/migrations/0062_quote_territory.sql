-- Territory pricing (11 Dec 2026): retail quotes are priced for the customer's local distributor, picked from
-- their ZIP code (src/lib/territories.ts). The quote keeps the ZIP and the territory it was priced for.
--   standard  · our standard end-customer list (incl. Capital Lumber, Utah)
--   hardwoods · CA, AZ, WA, OR, HI, MT
--   russin    · New England, NY, NJ, PA, DE, MD, DC, Virginia up to Charlottesville
--   blocked   · Michigan and Texas: no pricing may be sent (the app refuses to save these)
-- Older quotes keep null: they were priced with the standard list.

begin;

alter table public.quotes
  add column if not exists customer_zip text check (customer_zip is null or customer_zip ~ '^\d{5}$'),
  add column if not exists pricing_territory text check (pricing_territory is null or pricing_territory in ('standard', 'hardwoods', 'russin', 'blocked'));

notify pgrst, 'reload schema';

commit;
