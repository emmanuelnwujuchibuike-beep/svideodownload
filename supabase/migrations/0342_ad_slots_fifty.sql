-- ═══════════════════════════════════════════════════════════════════════════
--  0342 — every ad slot limit is 50, or what the admin sets (owner, 2026-12-10)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "Extend all slot limit to 50 or any set by admin."
--
-- 0205 pinned every format's slot_count at 10. A format's own slot_count wins over the admin's
-- "Slots per placement (default)" (Admin -> Ads, ad_platform_settings.default_slot_count), so that admin
-- setting changed nothing - All slots stood at 9 live ads of 10. Now every format follows the admin's
-- setting (slot_count null), and the setting is 50. Apps Studio keeps its own 5: it is a list of 5 spots
-- on screen (0337), not a rotation.
--
-- Idempotent. No semicolon inside any quoted string.

update public.ad_formats set slot_count = null, updated_at = now() where code <> 'STUDIO' and slot_count is not null;
update public.ad_platform_settings set default_slot_count = 50, updated_at = now() where default_slot_count < 50;
