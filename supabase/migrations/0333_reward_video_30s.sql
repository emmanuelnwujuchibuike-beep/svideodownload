-- 0333 - the Reward video format takes 30 seconds by default (owner, 2026-12-01: "make the reward ad 30 s, 15 s each ad — don't wait
-- for me to set it in the admin dashboard, do it as default").
--
-- ad_formats.max_duration_seconds for REWARD_VIDEO was seeded at 15 (0195). The Download-complete pair plays two ads of up to 15 s
-- each, and an advertiser may now upload up to 30 s there. Only RAISES it: a value the admin already set to 30 or more stays.
-- No semicolon appears inside any quoted string in this file.

update public.ad_formats set max_duration_seconds = 30 where code = 'REWARD_VIDEO' and (max_duration_seconds is null or max_duration_seconds < 30);
