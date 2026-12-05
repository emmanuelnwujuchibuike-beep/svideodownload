-- 0340 — ad.frenzsave.com: campaign applications and business enquiries (owner, 2026-12-04).
--
-- The ad site's /apply (a managed-campaign application from a brand or agency) and /contact (a business enquiry) are
-- stored here. Written ONLY by the server route /api/ads-site/enquiry with the service key, read and updated only by
-- the admin (Admin → Ad enquiries). No anon or member access at all.
--
-- ip_hash is a salted SHA-256 of the sender's address, kept only to rate-limit repeated sends. It is never shown.
--
-- No semicolons inside any string literal, and no dollar-quoted block (the migration runner splits on ";").

create table if not exists public.ad_enquiries (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('application', 'contact')),
  status text not null default 'new' check (status in ('new', 'in_review', 'contacted', 'approved', 'declined', 'closed', 'spam')),
  business_name text not null check (char_length(business_name) between 1 and 120),
  contact_name text not null check (char_length(contact_name) between 1 and 120),
  email text not null check (char_length(email) between 3 and 254),
  website text check (website is null or char_length(website) <= 300),
  category text check (category is null or char_length(category) <= 60),
  budget text check (budget is null or char_length(budget) <= 60),
  countries text check (countries is null or char_length(countries) <= 300),
  placements text[] not null default '{}' check (cardinality(placements) <= 30),
  duration text check (duration is null or char_length(duration) <= 60),
  message text not null check (char_length(message) between 1 and 4000),
  admin_note text check (admin_note is null or char_length(admin_note) <= 2000),
  ip_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ad_enquiries_created_idx on public.ad_enquiries (created_at desc);
create index if not exists ad_enquiries_status_idx on public.ad_enquiries (status, created_at desc);
create index if not exists ad_enquiries_ip_idx on public.ad_enquiries (ip_hash, created_at desc);

alter table public.ad_enquiries enable row level security;
revoke all on public.ad_enquiries from public, anon, authenticated;
