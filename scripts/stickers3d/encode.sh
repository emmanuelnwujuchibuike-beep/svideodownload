#!/usr/bin/env bash
# turn/<slug>/0001..0048.png (384px RGBA) -> <out>/<slug>.webp (still), <slug>-turn.webp (48-frame strip), <slug>-loop.webp (animated)
set -e
SRC=C:/Users/u/frenzsave-motion/stickers3d/turn
OUT=${OUT:-C:/Users/u/OneDrive/Documents/svideodownload/public/stickers/3d}
mkdir -p "$OUT"
for s in "$@"; do
  ffmpeg -y -hide_banner -loglevel error -i "$SRC/$s/0001.png" -vf "scale=256:256:flags=lanczos" -c:v libwebp -quality 85 -lossless 0 "$OUT/$s.webp"
  ffmpeg -y -hide_banner -loglevel error -framerate 15 -i "$SRC/$s/%04d.png" -vf "scale=160:160:flags=lanczos,tile=48x1" -frames:v 1 -c:v libwebp -quality 78 "$OUT/$s-turn.webp"
  ffmpeg -y -hide_banner -loglevel error -framerate 15 -i "$SRC/$s/%04d.png" -vf "scale=256:256:flags=lanczos" -c:v libwebp_anim -quality 55 -compression_level 6 -loop 0 -pix_fmt yuva420p "$OUT/$s-loop.webp"
  echo "$s $(stat -c %s "$OUT/$s.webp") $(stat -c %s "$OUT/$s-turn.webp") $(stat -c %s "$OUT/$s-loop.webp")"
done
