-- ═══════════════════════════════════════════════════════════════════════════
--  0348 — the twelve stock stickers get their Blender-rendered 3D artwork (2026-12-11)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "why not use blender to render 3D stickers that only animate one at a time".
--
-- Each stock sticker (0300) moves from its flat SVG to public/stickers/3d:
--   image_url      <slug>.webp        the still (frame 1 of the turntable)
--   animation_url  <slug>-loop.webp   the looping turn, shown on the sticker's own stage in the gift sheet
-- The 48-frame strip <slug>-turn.webp beside them is found by the app (lib/gift/sticker-url.ts), not stored.
--
-- Only a sticker whose artwork is STILL the stock SVG is changed, so an admin's own artwork survives. Each change is a
-- new revision in gift_sticker_revisions (changed = artwork, animation), as an admin save would record it.
--
-- Depends on 0291 and 0300. Safe to run twice. No semicolon inside any quoted string or comment. Dollar-quoted block last.

do $$
declare
  r     record;
  v_new public.gift_stickers%rowtype;
begin
  perform set_config('frenz.sticker_writer', 'on', true);
  for r in
    select s.id, s.slug from public.gift_stickers s
     where s.slug in ('heart', 'rose', 'flame', 'star', 'cake', 'coffee', 'moon', 'planet', 'rocket', 'diamond', 'gift', 'crown')
       and s.image_url in ('https://frenzsave.com/stickers/' || s.slug || '.svg', 'https://www.frenzsave.com/stickers/' || s.slug || '.svg')
  loop
    update public.gift_stickers
       set image_url = 'https://www.frenzsave.com/stickers/3d/' || r.slug || '.webp',
           animation_url = 'https://www.frenzsave.com/stickers/3d/' || r.slug || '-loop.webp',
           revision = revision + 1,
           updated_at = now()
     where id = r.id
    returning * into v_new;
    insert into public.gift_sticker_revisions (sticker_id, revision, slug, name, description, rarity, price_fgc, image_url, animation_url, category, featured, published, sort_order, archived_at, changed, changed_by)
    values (v_new.id, v_new.revision, v_new.slug, v_new.name, v_new.description, v_new.rarity, v_new.price_fgc, v_new.image_url, v_new.animation_url, v_new.category, v_new.featured,
            v_new.published, v_new.sort_order, v_new.archived_at, array['artwork', 'animation'], null);
  end loop;
  perform set_config('frenz.sticker_writer', 'off', true);
end
$$;
