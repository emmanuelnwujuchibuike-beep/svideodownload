-- 0353 (owner 2026-12-14): the store earns a flat 1 dollar on every sale, set per supplier in the admin.
--
--   automatic price = wholesale cost in US cents (at the market rate) + markup_cents, plus margin_bps on top of the
--   cost when an admin wants a percentage as well. Defaults: markup 100 cents, margin 0.
--   The 10 percent margin 0352 seeded was a default nobody chose, so it is reset to 0 here.

alter table public.store_suppliers add column if not exists markup_cents bigint not null default 100;
alter table public.store_suppliers drop constraint if exists store_suppliers_markup_chk;
alter table public.store_suppliers add constraint store_suppliers_markup_chk check (markup_cents between 0 and 100000);
alter table public.store_suppliers alter column margin_bps set default 0;
update public.store_suppliers set margin_bps = 0 where margin_bps = 1000;
-- re-price on the next cron sweep (within 10 minutes) once a catalogue exists
update public.store_suppliers set catalog_synced_at = null;
