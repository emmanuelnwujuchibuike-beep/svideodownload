-- ═══════════════════════════════════════════════════════════════════════════
--  0343 — one Download reward video for Download complete, HD and Batch (owner, 2026-12-10)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "Make video reward ad in self ad to be both HD, batch Download and Download complete together and not
-- separated."
--
-- The hd_download_reward placement becomes the one product sold for all three download moments. Serving shares
-- one pool between them (lib/ads-platform/reward-bundle.ts), and batch_download_reward / download_completed_interstitial
-- are no longer offered on their own (lib/ads-platform/offer.ts BUNDLED_PLACEMENTS) - nothing is deleted, every
-- campaign already bought keeps serving, and its price stays the one the admin set for HD download reward.
--
-- Idempotent. No semicolon inside any quoted string.

update public.ad_placements
   set name = 'Download reward video',
       description = 'One video ad at all three download moments - when a download completes, at the HD download unlock and at the Batch download unlock.',
       updated_at = now()
 where code = 'hd_download_reward';
