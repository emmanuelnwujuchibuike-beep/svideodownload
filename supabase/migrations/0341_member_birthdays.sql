-- ═══════════════════════════════════════════════════════════════════════════
--  0341 — member birthdays, for the automatic birthday email (owner, 2026-12-10)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "I want users to receive automatic birthday email on their birthday, users who set up date of birth."
--
-- The age check (0261) keeps only the outcome, never the date of birth. To know the birthday this keeps the
-- smallest part of it that is needed: the MONTH and the DAY - never the year, so no age can be read from it.
-- Written by the server when a member gives their date of birth (lib/age/server.ts recordAgeCheck), read by the
-- daily birthday cron (app/api/cron/birthday-emails). last_emailed_year makes the email once a year at most.
-- Service role only: RLS on, no policies.
--
-- Additive and idempotent. No semicolon inside any quoted string.

create table if not exists public.member_birthdays (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  birth_month       smallint not null,
  birth_day         smallint not null,
  last_emailed_year integer,
  updated_at        timestamptz not null default now(),
  constraint member_birthdays_month_chk check (birth_month between 1 and 12),
  constraint member_birthdays_day_chk check (birth_day between 1 and 31)
);
alter table public.member_birthdays add column if not exists last_emailed_year integer;
alter table public.member_birthdays add column if not exists updated_at timestamptz not null default now();

create index if not exists member_birthdays_day_idx on public.member_birthdays (birth_month, birth_day);

comment on table public.member_birthdays is '0341: the month and day of a member birthday (never the year), for the birthday email.';

alter table public.member_birthdays enable row level security;
