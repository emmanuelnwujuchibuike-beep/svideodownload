-- 0336 - who may download each wallpaper (owner, 2026-12-02: "make admin upload of Wallpaper from the Wallpaper page ... can be
-- selected which should be downloaded for free or pro users upwards, including existing wallpapers already uploaded. Admin can
-- mark and select multiple to be only downloaded by pro users and above").
--
--   access auto - as before: a 4K wallpaper is Pro and above, anything smaller is free (lib/wallpapers-limits.ts)
--   access free - everyone may download it, 4K or not
--   access pro  - Pro and Business only, whatever its size
--
-- Every existing wallpaper starts on auto, so nothing changes until the admin chooses.
-- No semicolon appears inside any quoted string in this file.

alter table public.wallpapers add column if not exists access text not null default 'auto';
alter table public.wallpapers drop constraint if exists wallpapers_access_chk;
alter table public.wallpapers add constraint wallpapers_access_chk check (access in ('auto', 'free', 'pro'));

comment on column public.wallpapers.access is 'Who may download it (0336): auto = Pro for 4K and free below, free = everyone, pro = Pro and Business only.';
