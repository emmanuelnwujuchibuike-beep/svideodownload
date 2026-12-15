-- 0356 · PRIVATE HISTORY STORAGE (owner, 2026-12-15): Free members keep up to 1 GB in Private (lib/monetization/plan.ts
-- privateStorageBytes; Pro and Business have no cap).
--
-- private_bytes = the size of the item's kept file in the private vault when it was made private (0 when no file is
-- kept - it then plays from its source and takes no storage). Cleared when the item returns to normal History. A
-- member's usage is the sum over their private rows, read only by the server (the browser never sees a private row).

alter table public.downloads add column if not exists private_bytes bigint;

comment on column public.downloads.private_bytes is 'Private History (0356): bytes this private item keeps in the private vault, counted against the plan Private storage cap. Null when not private.';
