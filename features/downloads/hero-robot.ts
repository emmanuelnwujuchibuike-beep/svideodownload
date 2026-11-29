/**
 * The 3D robot hero (owner, 2026-11-28, design/frenzsave-hero-robot.html): a glossy white robot hovering beside
 * "Save. / Discover.", holding a phone that downloads a video — four video cards fly into the phone, the ring fills,
 * the robot hops with happy eyes and sparkles burst, every 6.4 s.
 *
 * The design file draws it with Three.js (~150 kB of library, a PMREM studio environment, a 1024² soft shadow map and
 * a 360 × 760 canvas re-uploaded to the GPU many times a second). This is the SAME robot — the reference's shapes, sizes,
 * colours, lights and timeline — drawn by a small hand-written WebGL2 renderer, kept cool the way the wave is
 * (hero-wave.ts):
 *   · no library and no textures: the phone screen, the video cards, the glows and the contact shadow are drawn by
 *     their shaders, so nothing is ever uploaded per frame;
 *   · the studio reflections are a small analytic environment in the shader instead of a pre-filtered cube map, and
 *     there is no shadow-map pass;
 *   · parts that move together are merged into one mesh at start-up (about 40 draws a frame, each a handful of numbers);
 *   · its canvas is only the robot's own box (about 180 × 130 px), 30 fps and a 1.5× pixel cap on touch devices;
 *   · it stops off screen, in a background tab, while the wave has its turn, and for good on a device that cannot
 *     hold its frame rate; no GPU (a software renderer) → nothing is drawn and the wave's words stay.
 */

type V3 = [number, number, number];
type Geo = { pos: number[]; nor: number[]; uv: number[]; idx: number[] };

/* ───────────────────────── colour ───────────────────────── */

/** sRGB hex → linear. */
export function lin(hex: string): V3 {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as V3;
}
/** sRGB hex → 0..1 sRGB (an unlit, not tone-mapped colour shows as written). */
const srgb = (hex: string): V3 => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
/** three.js Color.setHSL, to sRGB 0..1. */
function hsl(h: number, s: number, l: number): V3 {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    const x = ((t % 1) + 1) % 1;
    return x < 1 / 6 ? p + (q - p) * 6 * x : x < 0.5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

/* ───────────────────────── the reference's materials ───────────────────────── */

export interface Mat {
  col: string;
  rough: number;
  metal: number;
  coat: number;
  coatRough: number;
  env: number;
}
export const MATS = {
  shell: { col: "#f7f5ff", rough: 0.22, metal: 0, coat: 1, coatRough: 0.08, env: 1.1 },
  lilac: { col: "#9f82ff", rough: 0.3, metal: 0, coat: 1, coatRough: 0.15, env: 1 },
  joint: { col: "#3a3550", rough: 0.35, metal: 0.6, coat: 0, coatRough: 0, env: 1.2 },
  seam: { col: "#cfc8e8", rough: 0.6, metal: 0, coat: 0, coatRough: 0, env: 1 },
  visor: { col: "#100c2c", rough: 0.06, metal: 0, coat: 1, coatRough: 0.02, env: 1.8 },
  metal: { col: "#cbc3e6", rough: 0.22, metal: 1, coat: 0, coatRough: 0, env: 1.4 },
  black: { col: "#060608", rough: 0.05, metal: 0, coat: 1, coatRough: 0.02, env: 1.6 },
  lens: { col: "#0b0b14", rough: 0.02, metal: 0.2, coat: 1, coatRough: 0, env: 2 },
  back: { col: "#d9d1f2", rough: 0.35, metal: 0, coat: 1, coatRough: 0, env: 1 },
  bump: { col: "#cfc6ec", rough: 0.2, metal: 0.5, coat: 0, coatRough: 0, env: 1.2 },
} as const satisfies Record<string, Mat>;
type MatKey = keyof typeof MATS;

/* ───────────────────────── geometry (three.js's own constructions) ───────────────────────── */

const empty = (): Geo => ({ pos: [], nor: [], uv: [], idx: [] });
const TAU = Math.PI * 2;

/** A surface of revolution around Y from a profile of [radius, y, normalR, normalY] (CapsuleGeometry is a lathe). */
function lathe(profile: number[][], seg: number): Geo {
  const g = empty();
  for (let j = 0; j <= seg; j++) {
    const a = (j / seg) * TAU;
    const s = Math.sin(a);
    const c = Math.cos(a);
    for (const [r, y, nr, ny] of profile) {
      g.pos.push(r! * s, y!, r! * c);
      g.nor.push(nr! * s, ny!, nr! * c);
      g.uv.push(j / seg, 0);
    }
  }
  const n = profile.length;
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      const b = a + n;
      g.idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return g;
}

export function capsule(r: number, len: number, capSeg: number, radSeg: number): Geo {
  const prof: number[][] = [];
  for (let i = 0; i <= capSeg; i++) {
    const a = -Math.PI / 2 + (i / capSeg) * (Math.PI / 2);
    prof.push([r * Math.cos(a), -len / 2 + r * Math.sin(a), Math.cos(a), Math.sin(a)]);
  }
  for (let i = 0; i <= capSeg; i++) {
    const a = (i / capSeg) * (Math.PI / 2);
    prof.push([r * Math.cos(a), len / 2 + r * Math.sin(a), Math.cos(a), Math.sin(a)]);
  }
  return lathe(prof, radSeg);
}

export function sphere(r: number, wSeg: number, hSeg: number, thetaLen = Math.PI): Geo {
  const g = empty();
  for (let y = 0; y <= hSeg; y++) {
    const v = y / hSeg;
    for (let x = 0; x <= wSeg; x++) {
      const u = x / wSeg;
      const nx = -Math.cos(u * TAU) * Math.sin(v * thetaLen);
      const ny = Math.cos(v * thetaLen);
      const nz = Math.sin(u * TAU) * Math.sin(v * thetaLen);
      g.pos.push(r * nx, r * ny, r * nz);
      g.nor.push(nx, ny, nz);
      g.uv.push(u, 1 - v);
    }
  }
  for (let y = 0; y < hSeg; y++) {
    for (let x = 0; x < wSeg; x++) {
      const a = y * (wSeg + 1) + x + 1;
      const b = y * (wSeg + 1) + x;
      const c = (y + 1) * (wSeg + 1) + x;
      const d = (y + 1) * (wSeg + 1) + x + 1;
      if (y !== 0) g.idx.push(a, b, d);
      if (y !== hSeg - 1 || thetaLen < Math.PI) g.idx.push(b, c, d);
    }
  }
  return g;
}

/** In the XY plane, around Z — three.js TorusGeometry. */
export function torus(R: number, t: number, radSeg: number, tubSeg: number, arc = TAU): Geo {
  const g = empty();
  for (let j = 0; j <= radSeg; j++) {
    for (let i = 0; i <= tubSeg; i++) {
      const u = (i / tubSeg) * arc;
      const v = (j / radSeg) * TAU;
      const x = (R + t * Math.cos(v)) * Math.cos(u);
      const y = (R + t * Math.cos(v)) * Math.sin(u);
      const z = t * Math.sin(v);
      const cx = R * Math.cos(u);
      const cy = R * Math.sin(u);
      const l = Math.hypot(x - cx, y - cy, z) || 1;
      g.pos.push(x, y, z);
      g.nor.push((x - cx) / l, (y - cy) / l, z / l);
      g.uv.push(i / tubSeg, j / radSeg);
    }
  }
  for (let j = 1; j <= radSeg; j++) {
    for (let i = 1; i <= tubSeg; i++) {
      const a = (tubSeg + 1) * j + i - 1;
      const b = (tubSeg + 1) * (j - 1) + i - 1;
      const c = (tubSeg + 1) * (j - 1) + i;
      const d = (tubSeg + 1) * j + i;
      g.idx.push(a, b, d, b, c, d);
    }
  }
  return g;
}

export function cylinder(rt: number, rb: number, h: number, seg: number, open = false): Geo {
  const g = empty();
  const slope = (rb - rt) / h;
  for (let y = 0; y <= 1; y++) {
    const r = y * (rb - rt) + rt;
    for (let x = 0; x <= seg; x++) {
      const th = (x / seg) * TAU;
      const s = Math.sin(th);
      const c = Math.cos(th);
      const l = Math.hypot(s, slope, c);
      g.pos.push(r * s, -y * h + h / 2, r * c);
      g.nor.push(s / l, slope / l, c / l);
      g.uv.push(x / seg, 1 - y);
    }
  }
  for (let x = 0; x < seg; x++) g.idx.push(x, x + seg + 1, x + 1, x + seg + 1, x + seg + 2, x + 1);
  if (!open) {
    for (const top of [true, false]) {
      const r = top ? rt : rb;
      if (r <= 0) continue;
      const y = top ? h / 2 : -h / 2;
      const ny = top ? 1 : -1;
      const c0 = g.pos.length / 3;
      g.pos.push(0, y, 0);
      g.nor.push(0, ny, 0);
      g.uv.push(0.5, 0.5);
      for (let x = 0; x <= seg; x++) {
        const th = (x / seg) * TAU;
        g.pos.push(r * Math.sin(th), y, r * Math.cos(th));
        g.nor.push(0, ny, 0);
        g.uv.push(0.5, 0.5);
      }
      for (let x = 0; x < seg; x++) {
        if (top) g.idx.push(c0, c0 + 1 + x, c0 + 2 + x);
        else g.idx.push(c0, c0 + 2 + x, c0 + 1 + x);
      }
    }
  }
  return g;
}

export function circle(r: number, seg: number): Geo {
  const g = empty();
  g.pos.push(0, 0, 0);
  g.nor.push(0, 0, 1);
  g.uv.push(0.5, 0.5);
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * TAU;
    g.pos.push(r * Math.cos(a), r * Math.sin(a), 0);
    g.nor.push(0, 0, 1);
    g.uv.push(0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2);
  }
  for (let i = 1; i <= seg; i++) g.idx.push(i, i + 1, 0);
  return g;
}

export function plane(w: number, h: number): Geo {
  return { pos: [-w / 2, -h / 2, 0, w / 2, -h / 2, 0, -w / 2, h / 2, 0, w / 2, h / 2, 0], nor: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 0, 1, 1, 1], idx: [0, 1, 2, 1, 3, 2] };
}

/** three.js RoundedBoxGeometry(w, h, d, segments, radius) — every face, every vertex on the rounded surface. */
export function roundedBox(w: number, h: number, d: number, S: number, r: number): Geo {
  const he = [w / 2, h / 2, d / 2];
  r = Math.min(r, he[0]!, he[1]!, he[2]!);
  const g = empty();
  const coords = (e: number) => {
    const a: number[] = [];
    for (let i = 0; i <= S; i++) a.push(-e + (r * i) / S);
    for (let i = S; i >= 0; i--) a.push(e - (r * i) / S);
    return a;
  };
  for (let a = 0; a < 3; a++) {
    for (const s of [1, -1]) {
      const u = (a + 1) % 3;
      const v = (a + 2) % 3;
      const cu = coords(he[u]!);
      const cv = coords(he[v]!);
      const base = g.pos.length / 3;
      for (const pv of cv) {
        for (const pu of cu) {
          const p = [0, 0, 0];
          p[a] = s * he[a]!;
          p[u] = pu;
          p[v] = pv;
          const q = p.map((c, i) => Math.max(-(he[i]! - r), Math.min(he[i]! - r, c)));
          const n = p.map((c, i) => c - q[i]!);
          const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
          for (let i = 0; i < 3; i++) {
            g.nor.push(n[i]! / l);
            g.pos.push(q[i]! + (n[i]! / l) * r);
          }
          g.uv.push((pu + he[u]!) / (2 * he[u]!), (pv + he[v]!) / (2 * he[v]!));
        }
      }
      const W = cu.length;
      for (let j = 0; j < cv.length - 1; j++) {
        for (let i = 0; i < W - 1; i++) {
          const k = base + j * W + i;
          // keep the winding outward on both sides
          if (s > 0) g.idx.push(k, k + 1, k + W, k + 1, k + W + 1, k + W);
          else g.idx.push(k, k + W, k + 1, k + 1, k + W, k + W + 1);
        }
      }
    }
  }
  return g;
}

function octahedron(r: number): Geo {
  const v: V3[] = [[r, 0, 0], [-r, 0, 0], [0, r, 0], [0, -r, 0], [0, 0, r], [0, 0, -r]];
  const f = [[0, 2, 4], [0, 4, 3], [0, 3, 5], [0, 5, 2], [1, 2, 5], [1, 5, 3], [1, 3, 4], [1, 4, 2]];
  const g = empty();
  for (const t of f) {
    const [a, b, c] = t.map((i) => v[i]!) as [V3, V3, V3];
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) {
      g.idx.push(g.pos.length / 3);
      g.pos.push(...p);
      g.nor.push(...n);
      g.uv.push(0, 0);
    }
  }
  return g;
}

/* ───────────────────────── math ───────────────────────── */

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** out = a × b (column-major 4×4). */
function mul(out: Float32Array, a: Float32Array, b: Float32Array): Float32Array {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4]!;
    const b1 = b[c * 4 + 1]!;
    const b2 = b[c * 4 + 2]!;
    const b3 = b[c * 4 + 3]!;
    for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r]! * b0 + a[4 + r]! * b1 + a[8 + r]! * b2 + a[12 + r]! * b3;
  }
  return out;
}
/** T · R · S, R from Euler XYZ (three.js's default order) or from a quaternion. */
function compose(out: Float32Array, p: V3, e: V3, s: V3, q: number[] | null): Float32Array {
  let m00, m01, m02, m10, m11, m12, m20, m21, m22;
  if (q) {
    const [x, y, z, w] = q as [number, number, number, number];
    m00 = 1 - 2 * (y * y + z * z); m01 = 2 * (x * y - z * w); m02 = 2 * (x * z + y * w);
    m10 = 2 * (x * y + z * w); m11 = 1 - 2 * (x * x + z * z); m12 = 2 * (y * z - x * w);
    m20 = 2 * (x * z - y * w); m21 = 2 * (y * z + x * w); m22 = 1 - 2 * (x * x + y * y);
  } else {
    const a = Math.cos(e[0]), b = Math.sin(e[0]), c = Math.cos(e[1]), d = Math.sin(e[1]), f = Math.cos(e[2]), g = Math.sin(e[2]);
    m00 = c * f; m01 = -c * g; m02 = d;
    m10 = a * g + b * f * d; m11 = a * f - b * g * d; m12 = -b * c;
    m20 = b * g - a * f * d; m21 = b * f + a * g * d; m22 = a * c;
  }
  out[0] = m00 * s[0]; out[1] = m10 * s[0]; out[2] = m20 * s[0]; out[3] = 0;
  out[4] = m01 * s[1]; out[5] = m11 * s[1]; out[6] = m21 * s[1]; out[7] = 0;
  out[8] = m02 * s[2]; out[9] = m12 * s[2]; out[10] = m22 * s[2]; out[11] = 0;
  out[12] = p[0]; out[13] = p[1]; out[14] = p[2]; out[15] = 1;
  return out;
}
const apply = (m: Float32Array, p: V3): V3 => [
  m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
  m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
  m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
];
/** The inverse-transpose of the upper 3×3 (normals under a non-uniform scale). */
function normalMat(out: Float32Array, m: Float32Array): Float32Array {
  const a = m[0]!, b = m[1]!, c = m[2]!, d = m[4]!, e = m[5]!, f = m[6]!, g = m[8]!, h = m[9]!, i = m[10]!;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C || 1;
  out[0] = A / det; out[1] = B / det; out[2] = C / det;
  out[3] = -(b * i - c * h) / det; out[4] = (a * i - c * g) / det; out[5] = -(a * h - b * g) / det;
  out[6] = (b * f - c * e) / det; out[7] = -(a * f - c * d) / det; out[8] = (a * e - b * d) / det;
  return out;
}
/** The quaternion turning +Y onto `d` (three.js setFromUnitVectors). */
function fromUp(d: V3): number[] {
  const r = d[1] + 1;
  if (r < 1e-6) return [1, 0, 0, 0];
  const q = [d[2], 0, -d[0], r];
  const l = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!);
  return q.map((v) => v / l);
}

function bake(g: Geo, m: Float32Array, into: Geo) {
  const n = normalMat(new Float32Array(9), m);
  const base = into.pos.length / 3;
  for (let i = 0; i < g.pos.length; i += 3) {
    into.pos.push(...apply(m, [g.pos[i]!, g.pos[i + 1]!, g.pos[i + 2]!]));
    const x = g.nor[i]!, y = g.nor[i + 1]!, z = g.nor[i + 2]!;
    into.nor.push(...norm([n[0]! * x + n[3]! * y + n[6]! * z, n[1]! * x + n[4]! * y + n[7]! * z, n[2]! * x + n[5]! * y + n[8]! * z]));
  }
  into.uv.push(...g.uv);
  for (const k of g.idx) into.idx.push(k + base);
}
const at = (p: V3, e: V3 = [0, 0, 0], s: V3 = [1, 1, 1]) => compose(new Float32Array(16), p, e, s, null);

/* ───────────────────────── the scene graph ───────────────────────── */

export class Node {
  p: V3 = [0, 0, 0];
  r: V3 = [0, 0, 0];
  s: V3 = [1, 1, 1];
  q: number[] | null = null;
  visible = true;
  readonly local = new Float32Array(16);
  readonly world = new Float32Array(16);
  constructor(readonly parent: Node | null) {}
  update() {
    compose(this.local, this.p, this.r, this.s, this.q);
    if (this.parent) mul(this.world, this.parent.world, this.local);
    else this.world.set(this.local);
  }
  /** visible only if every ancestor is */
  shown(): boolean {
    return this.visible && (!this.parent || this.parent.shown());
  }
}

/** Kinds of drawing: lit PBR, flat colour, an additive glow, a video card, the phone's screen, the contact shadow. */
type Kind = "lit" | "basic" | "halo" | "card" | "screen" | "shadow";
export interface Part {
  node: Node;
  geo: Geo;
  kind: Kind;
  mat?: MatKey;
  /** basic / halo / sparkle colour (sRGB 0..1) */
  col?: V3;
  col2?: V3;
  opacity?: number;
  /** halo size in world units */
  size?: number;
}

/**
 * The reference robot, part by part, with its numbers. Parts that never move apart are baked into one mesh per
 * material. Returns the nodes the animation drives.
 */
export function buildRobot() {
  const parts: Part[] = [];
  const scene = new Node(null);
  const robot = new Node(scene);
  const head = new Node(robot);
  head.p = [0, 0.58, 0];
  const phone = new Node(robot);

  // merged static meshes: one per (parent, material)
  const merged = new Map<string, Part>();
  const add = (parent: Node, mat: MatKey, g: Geo, m: Float32Array) => {
    const key = `${parent === robot ? "r" : parent === head ? "h" : "p"}:${mat}`;
    let p = merged.get(key);
    if (!p) {
      p = { node: parent, geo: empty(), kind: "lit", mat };
      merged.set(key, p);
      parts.push(p);
    }
    bake(g, m, p.geo);
  };
  const own = (parent: Node, part: Omit<Part, "node">, setup?: (n: Node) => void) => {
    const n = new Node(parent);
    setup?.(n);
    parts.push({ ...part, node: n });
    return n;
  };
  const RX = Math.PI / 2;

  /* body */
  add(robot, "shell", capsule(0.56, 0.42, 12, 36), at([0, -0.42, 0]));
  add(robot, "lilac", torus(0.566, 0.045, 14, 64), at([0, -0.5, 0], [RX, 0, 0]));
  add(robot, "seam", torus(0.562, 0.008, 8, 64), at([0, -0.2, 0], [RX, 0, 0]));
  add(robot, "metal", torus(0.12, 0.025, 12, 40), at([0, -0.3, 0.55]));
  own(robot, { geo: circle(0.11, 40), kind: "basic", col: srgb("#b9a3ff") }, (n) => (n.p = [0, -0.3, 0.552]));
  add(robot, "joint", cylinder(0.2, 0.28, 0.16, 32, true), at([0, -1.02, 0]));
  own(robot, { geo: circle(0.19, 32), kind: "basic", col: srgb("#9fe8ff") }, (n) => {
    n.p = [0, -1.1, 0];
    n.r = [RX, 0, 0];
  });
  add(robot, "joint", cylinder(0.16, 0.2, 0.2, 24), at([0, 0.06, 0]));

  /* head */
  add(head, "shell", roundedBox(1.36, 1.02, 1.0, 8, 0.34), at([0, 0, 0]));
  add(head, "seam", roundedBox(1.372, 0.012, 1.012, 4, 0.006), at([0, -0.33, 0]));
  add(head, "visor", roundedBox(1.1, 0.72, 0.2, 6, 0.18), at([0, -0.02, 0.43]));
  add(head, "joint", roundedBox(1.14, 0.76, 0.16, 6, 0.19), at([0, -0.02, 0.41]));
  for (const s of [-1, 1]) {
    add(head, "lilac", cylinder(0.16, 0.16, 0.1, 36), at([s * 0.7, 0, 0], [0, 0, Math.PI / 2]));
    add(head, "metal", cylinder(0.09, 0.09, 0.04, 28), at([s * 0.76, 0, 0], [0, 0, Math.PI / 2]));
  }
  add(head, "joint", cylinder(0.05, 0.07, 0.06, 20), at([0, 0.53, 0]));
  add(head, "metal", cylinder(0.018, 0.025, 0.26, 12), at([0, 0.66, 0]));
  const glow = srgb("#8ff0ff");
  const eyeGeo = capsule(0.075, 0.11, 8, 20);
  const eyeL = own(head, { geo: eyeGeo, kind: "basic", col: glow }, (n) => (n.p = [-0.23, 0.03, 0.545]));
  const eyeR = own(head, { geo: eyeGeo, kind: "basic", col: glow }, (n) => (n.p = [0.23, 0.03, 0.545]));
  const happyGeo = torus(0.1, 0.03, 10, 24, Math.PI);
  const hapL = own(head, { geo: happyGeo, kind: "basic", col: glow }, (n) => (n.p = [-0.23, 0, 0.545]));
  const hapR = own(head, { geo: happyGeo, kind: "basic", col: glow }, (n) => (n.p = [0.23, 0, 0.545]));
  const mouth = own(head, { geo: torus(0.075, 0.022, 10, 24, Math.PI), kind: "basic", col: glow }, (n) => {
    n.r = [0, 0, Math.PI];
    n.p = [0, -0.17, 0.545];
  });
  const tipPart: Part = { node: new Node(head), geo: sphere(0.07, 24, 18), kind: "basic", col: srgb("#c3aaff") };
  tipPart.node.p = [0, 0.82, 0];
  parts.push(tipPart);

  /* phone: titanium frame, black glass, back, camera bump, lenses, buttons, the screen */
  const PW = 0.58, PH = 1.16, PD = 0.05;
  add(phone, "metal", roundedBox(PW, PH, PD, 6, 0.09), at([0, 0, 0]));
  add(phone, "black", roundedBox(PW - 0.012, PH - 0.012, 0.012, 4, 0.085), at([0, 0, PD / 2 - 0.002]));
  add(phone, "back", roundedBox(PW - 0.02, PH - 0.02, 0.01, 4, 0.08), at([0, 0, -PD / 2 + 0.002]));
  add(phone, "bump", roundedBox(0.24, 0.24, 0.03, 4, 0.06), at([-0.13, 0.38, -PD / 2 - 0.012]));
  for (const [x, y] of [[-0.18, 0.43], [-0.08, 0.43], [-0.13, 0.33]] as const) {
    add(phone, "metal", cylinder(0.042, 0.042, 0.025, 24), at([x, y, -PD / 2 - 0.035], [RX, 0, 0]));
    add(phone, "lens", cylinder(0.03, 0.03, 0.027, 24), at([x, y, -PD / 2 - 0.036], [RX, 0, 0]));
  }
  for (const [x, y, hh] of [[PW / 2 + 0.004, 0.25, 0.14], [-PW / 2 - 0.004, 0.3, 0.07], [-PW / 2 - 0.004, 0.16, 0.1], [-PW / 2 - 0.004, 0.04, 0.1]] as const) {
    add(phone, "metal", roundedBox(0.012, hh, 0.02, 2, 0.005), at([x, y, 0]));
  }
  const screen: Part = { node: new Node(phone), geo: plane(PW - 0.045, PH - 0.045), kind: "screen" };
  screen.node.p = [0, 0, PD / 2 + 0.0055];
  parts.push(screen);

  /* arms: shoulder ball → upper arm → elbow → forearm → hand with thumb */
  const armGeo = capsule(0.085, 1, 8, 20);
  const limbPart = (geo: Geo, mat: MatKey) => own(robot, { geo, kind: "lit", mat });
  const mk = () => ({
    sh: limbPart(sphere(0.15, 28, 20), "lilac"),
    up: limbPart(armGeo, "shell"),
    el: limbPart(sphere(0.1, 24, 16), "joint"),
    fo: limbPart(armGeo, "shell"),
    hand: limbPart(sphere(0.12, 28, 20), "lilac"),
    th: limbPart(capsule(0.04, 0.09, 6, 12), "lilac"),
  });
  const L = mk();
  const R = mk();
  L.hand.s = [0.9, 1.05, 0.8];
  R.hand.s = [0.9, 1.05, 0.8];

  /* hover ring + contact shadow (scene space) */
  const hover = own(scene, { geo: torus(0.42, 0.03, 10, 48), kind: "basic", col: srgb("#b9a3ff"), opacity: 0.55 }, (n) => {
    n.r = [RX, 0, 0];
    n.p = [0, -1.32, 0];
  });
  const shadowPart: Part = { node: new Node(scene), geo: plane(1.7, 1.7), kind: "shadow", opacity: 1 };
  shadowPart.node.r = [-RX, 0, 0];
  shadowPart.node.p = [0, -1.5, 0];
  parts.unshift(shadowPart); // drawn first: under everything

  /* flying video cards and sparkles (scene space) */
  const cardGeo = plane(0.4, 0.5);
  const cards = ([["#ff8fc7", "#8b5cf6"], ["#7dd3fc", "#6366f1"], ["#fbbf24", "#f43f5e"], ["#a78bfa", "#4f46e5"]] as const).map(([a, b]) => {
    const p: Part = { node: new Node(scene), geo: cardGeo, kind: "card", col: srgb(a), col2: srgb(b), opacity: 1 };
    parts.push(p);
    return p;
  });
  const sparkGeo = octahedron(0.055);
  const sparks = Array.from({ length: 12 }, (_, i) => {
    const p: Part = { node: new Node(scene), geo: sparkGeo, kind: "basic", col: srgb(i % 3 ? "#ffd36b" : "#ffffff"), opacity: 1 };
    const a = (i / 12) * TAU;
    parts.push(p);
    return { p, v: [Math.cos(a) * 1.1, Math.sin(a) * 0.9 + 0.6, 0.3] as V3 };
  });

  /* the soft glows (the reference's additive sprites), last */
  const halo = (parent: Node, hex: string, size: number, p: V3) => {
    const part: Part = { node: new Node(parent), geo: plane(1, 1), kind: "halo", col: srgb(hex), size, opacity: 1 };
    part.node.p = p;
    parts.push(part);
    return part;
  };
  const coreHalo = halo(robot, "#b39bff", 0.55, [0, -0.3, 0.6]);
  const jetHalo = halo(robot, "#8fd8ff", 0.9, [0, -1.18, 0]);
  const haloL = halo(head, "#7fe9ff", 0.42, [-0.23, 0.03, 0.58]);
  const haloR = halo(head, "#7fe9ff", 0.42, [0.23, 0.03, 0.58]);
  const tipHalo = halo(head, "#c3aaff", 0.5, [0, 0.82, 0]);

  // every node, parents before children (update order)
  const nodes: Node[] = [];
  const seen = new Set<Node>();
  const visit = (n: Node | null) => {
    if (!n || seen.has(n)) return;
    visit(n.parent);
    seen.add(n);
    nodes.push(n);
  };
  for (const p of parts) visit(p.node);
  visit(head);

  const ring = parts.find((x) => x.node === hover)!;
  return { parts, nodes, scene, robot, head, phone, PW, PD, eyeL, eyeR, hapL, hapR, mouth, tip: tipPart, screen, L, R, hover, ring, shadow: shadowPart, cards, sparks, coreHalo, jetHalo, haloL, haloR, tipHalo };
}
export type Robot = ReturnType<typeof buildRobot>;

/* ───────────────────────── the reference's timeline ───────────────────────── */

export const LOOP = 6.4;
const cl = (x: number) => Math.max(0, Math.min(1, x));
const seg = (t: number, a: number, b: number) => cl((t - a) / (b - a));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const outBack = (x: number) => 1 + 2.6 * Math.pow(x - 1, 3) + 1.6 * Math.pow(x - 1, 2);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;

export interface FrameState {
  /** download progress 0..1 and whether it shows "Saved" */
  progress: number;
  done: boolean;
  /** the phone's screen light (the reference's PointLight), world position and intensity */
  screenLight: V3;
  screenI: number;
}

/** Pose the robot for time T (seconds) — the reference's frame(T), number for number. */
export function pose(R: Robot, T: number): FrameState {
  const t = T % LOOP;
  const done = t >= 3.7 && t < 5.9;
  const cel = seg(t, 3.7, 4.1) * (1 - seg(t, 5.5, 5.9));
  const p = ease(seg(t, 0.5, 3.6));
  const hop = t > 3.7 && t < 4.35 ? Math.sin(((t - 3.7) / 0.65) * Math.PI) * 0.3 : 0;
  const { robot, head, phone } = R;
  robot.p = [0, Math.sin(T * 2.1) * 0.06 + hop, 0];
  robot.r = [0, -0.42 + Math.sin(T * 0.9) * 0.05 + cel * 0.25, Math.sin(T * 1.3) * 0.02];
  head.r = [lerp(0.32, -0.08, cel) + Math.sin(T * 1.7) * 0.02, lerp(0.12, 0.18, cel) + Math.sin(T * 0.8) * 0.04, lerp(0.05, -0.12, cel) + Math.sin(T * 1.1) * 0.03];

  const blink = (t > 1.3 && t < 1.42) || (t > 5.95 && t < 6.07) ? 0.12 : 1;
  R.eyeL.visible = R.eyeR.visible = cel < 0.5;
  R.hapL.visible = R.hapR.visible = cel >= 0.5;
  R.eyeL.s = R.eyeR.s = [1, blink, 1];
  R.haloL.opacity = R.haloR.opacity = blink < 1 ? 0.2 : 0.85;
  R.mouth.s = [1 + cel * 0.5, 1 + cel * 0.6, 1];
  const pulse = 0.5 + 0.5 * Math.sin(T * 5);
  R.tip.col = hsl(0.72, 0.9, Math.min(1, 0.72 + 0.12 * pulse + cel * 0.1));
  R.tipHalo.opacity = 0.5 + 0.4 * pulse;
  R.coreHalo.opacity = cl(0.45 + 0.35 * Math.sin(T * 3) + cel * 0.3);
  R.jetHalo.size = 0.9 * (0.85 + 0.12 * Math.sin(T * 9));
  R.hover.s = Array(3).fill(1 + 0.06 * Math.sin(T * 3)) as V3;
  R.ring.opacity = 0.35 + 0.2 * Math.sin(T * 3);
  const sh = 1 - robot.p[1] * 0.5;
  R.shadow.node.s = [sh, sh, 1];
  R.shadow.opacity = cl(1 - robot.p[1] * 0.9);

  phone.p = [lerp(-0.18, -0.42, cel), lerp(-0.42, -0.34, cel), lerp(0.8, 0.88, cel)];
  phone.r = [lerp(-0.38, -0.08, cel), lerp(0.55, 0.5, cel), lerp(0.1, 0.12, cel)];

  // the arms reach for the phone's edges: the phone's own local matrix places the hands
  compose(phone.local, phone.p, phone.r, phone.s, null);
  const PW = R.PW, PD = R.PD;
  const hL = apply(phone.local, [-PW / 2 - 0.02, -0.2, -0.01]);
  const tL = apply(phone.local, [-PW / 2 + 0.06, -0.14, PD / 2 + 0.04]);
  const hR = apply(phone.local, [PW / 2 + 0.02, -0.06, -0.01]);
  const tR = apply(phone.local, [PW / 2 - 0.06, 0, PD / 2 + 0.04]);
  arm(R.L, [-0.68, -0.12, 0.05], hL, tL, -1);
  arm(R.R, [0.68, -0.12, 0.05], hR, tR, 1);

  // world positions for the cards and sparkles
  for (const n of R.nodes) n.update();
  const phW = apply(phone.world, [0, 0, 0]);
  R.cards.forEach((c, i) => {
    const s = seg(t, 0.45 + i * 0.75, 1.25 + i * 0.75);
    c.node.visible = s > 0 && s < 1;
    if (!c.node.visible) return;
    const e = ease(s);
    const sx = 1.15 + i * 0.08, sy = 1.3 - i * 0.06;
    c.node.p = [lerp(sx, phW[0], e), lerp(sy, phW[1], e) + Math.sin(e * Math.PI) * 0.45, lerp(0.2, phW[2] + 0.1, e)];
    c.node.r = [Math.sin(s * 5) * 0.3, -0.4 + s * 0.6, lerp(0.4, -0.2, e)];
    const k = lerp(1, 0.18, Math.pow(e, 1.6));
    c.node.s = [k, k, k];
    c.opacity = 1 - seg(s, 0.85, 1);
  });
  const sp = seg(t, 3.72, 4.7);
  R.sparks.forEach(({ p: m, v }, i) => {
    m.node.visible = sp > 0 && sp < 1;
    if (!m.node.visible) return;
    const e = 1 - Math.pow(1 - sp, 2);
    m.node.p = [phW[0] + v[0] * e, phW[1] + 0.25 + v[1] * e - sp * sp * 0.5, phW[2] + v[2]];
    m.node.r = [T * 3 + i, T * 2, 0];
    const k = outBack(seg(sp, 0, 0.3)) * (1 - seg(sp, 0.6, 1));
    m.node.s = [k, k, k];
    m.opacity = 1 - seg(sp, 0.7, 1);
  });
  // only the cards and sparkles moved since the pass above — nothing hangs from them
  for (const c of R.cards) if (c.node.visible) c.node.update();
  for (const m of R.sparks) if (m.p.node.visible) m.p.node.update();
  return { progress: p, done, screenLight: apply(phone.world, [0, 0, 0.5]), screenI: 2.2 + (done ? 1.5 : 0) };
}

function arm(A: Robot["L"], sh: V3, hand: V3, thumb: V3, side: number) {
  const el: V3 = [(sh[0] + hand[0]) / 2 + side * 0.16, (sh[1] + hand[1]) / 2 - 0.16, (sh[2] + hand[2]) / 2 - 0.05];
  A.sh.p = sh;
  limb(A.up, sh, el);
  A.el.p = el;
  limb(A.fo, el, hand);
  A.hand.p = hand;
  limb(A.th, hand, thumb);
  A.th.s = [1, 1, 1];
  A.th.p = [hand[0] + (thumb[0] - hand[0]) * 0.6, hand[1] + (thumb[1] - hand[1]) * 0.6, hand[2] + (thumb[2] - hand[2]) * 0.6];
}
function limb(n: Node, a: V3, b: V3) {
  const d = sub(b, a);
  const len = Math.hypot(d[0], d[1], d[2]);
  n.p = [a[0] + d[0] / 2, a[1] + d[1] / 2, a[2] + d[2] / 2];
  n.q = fromUp(norm(d));
  n.s = [1, Math.max(0.01, len - 0.17), 1];
}

/* ───────────────────────── shaders ───────────────────────── */

const VS = `#version 300 es
precision highp float;
precision highp int;
in vec3 aPos; in vec3 aNor; in vec2 aUv;
uniform mat4 uVP, uM; uniform mat3 uN;
uniform int uKind; uniform float uSize; uniform mat4 uV;
out vec3 vW; out vec3 vN; out vec2 vUv;
void main() {
  vUv = aUv;
  if (uKind == 2) {
    // a glow: a quad that always faces the camera, centred on the node
    vec3 c = (uM * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 right = vec3(uV[0][0], uV[1][0], uV[2][0]);
    vec3 up = vec3(uV[0][1], uV[1][1], uV[2][1]);
    vW = c + (right * aPos.x + up * aPos.y) * uSize;
    vN = vec3(0.0, 0.0, 1.0);
  } else {
    vW = (uM * vec4(aPos, 1.0)).xyz;
    vN = uN * aNor;
  }
  gl_Position = uVP * vec4(vW, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
precision highp int;
in vec3 vW; in vec3 vN; in vec2 vUv;
uniform int uKind;
uniform vec3 uCam, uCol, uCol2;
uniform float uRough, uMetal, uCoat, uCoatRough, uEnv, uAlpha;
uniform vec3 uSky, uGnd, uKeyD, uKeyC, uFillD, uFillC, uRimP, uRimC, uScrP, uScrC;
uniform float uProg, uDone, uDark;
out vec4 o;
const float PI = 3.14159265;
vec3 aces(vec3 c) {
  c *= 1.05 / 0.6;
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  vec3 a = c * (c + 0.0245786) - 0.000090537;
  vec3 b = c * (0.983729 * c + 0.4329510) + 0.238081;
  c = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * (a / b);
  return clamp(c, 0.0, 1.0);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float ggx(float nh, float a) { float a2 = a * a; float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
float vis(float nl, float nv, float a) { float a2 = a * a; return 0.5 / max(nl * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * nl * nl), 1e-5); }
// a soft studio (the reference's RoomEnvironment): a bright ceiling, a lilac floor, two soft boxes
vec3 studio(vec3 d, float r) {
  float k = mix(64.0, 3.0, r);
  vec3 c = mix(uGnd * 0.55, vec3(1.0), smoothstep(-0.35, 0.75, d.y)) * 0.55;
  c += vec3(2.6) * pow(max(dot(d, normalize(vec3(-0.55, 0.75, 0.45))), 0.0), k) * (1.0 - r * 0.6);
  c += vec3(1.5, 1.45, 1.7) * pow(max(dot(d, normalize(vec3(0.8, 0.25, 0.55))), 0.0), k) * (1.0 - r * 0.6);
  return c;
}
vec3 direct(vec3 N, vec3 V, vec3 L, vec3 C, vec3 diff, vec3 F0, float a, float ca) {
  float nl = max(dot(N, L), 0.0); if (nl <= 0.0) return vec3(0.0);
  vec3 H = normalize(L + V); float nv = max(abs(dot(N, V)), 1e-4), nh = max(dot(N, H), 0.0), vh = max(dot(V, H), 0.0);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - vh, 5.0);
  vec3 c = diff / PI + F * ggx(nh, a) * vis(nl, nv, a);
  if (uCoat > 0.0) { float Fc = 0.04 + 0.96 * pow(1.0 - vh, 5.0); c = c * (1.0 - uCoat * Fc) + uCoat * Fc * ggx(nh, ca) * vis(nl, nv, ca); }
  return C * nl * c;
}
float rrect(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
void main() {
  if (uKind == 1) { o = vec4(uCol * uAlpha, uAlpha); return; }
  if (uKind == 2) {
    float d = length(vUv - 0.5) * 2.0;
    float a = d < 0.35 ? mix(0.9, 0.35, d / 0.35) : mix(0.35, 0.0, (d - 0.35) / 0.65);
    a = max(a, 0.0) * uAlpha;
    o = vec4(uCol * a, 0.0); return; // additive
  }
  if (uKind == 5) { float d = length(vUv - 0.5) * 2.0; float a = 0.5 * clamp(1.0 - d, 0.0, 1.0) * uAlpha * (1.0 - uDark * 0.4); o = vec4(vec3(50.0, 30.0, 130.0) / 255.0 * a, a); return; }
  if (uKind == 3) {
    // a video card: a rounded gradient card with a white play button
    vec2 p = (vUv - 0.5) * vec2(128.0, 160.0);
    float card = 1.0 - smoothstep(-1.0, 1.0, rrect(p, vec2(64.0, 80.0), 22.0));
    vec3 c = mix(uCol, uCol2, clamp((vUv.x + (1.0 - vUv.y)) * 0.5, 0.0, 1.0));
    float disc = 1.0 - smoothstep(25.0, 27.0, length(p));
    c = mix(c, vec3(0.97), disc * 0.95);
    vec2 q = p - vec2(2.0, 0.0);
    float tri = step(-8.0, q.x) * step(abs(q.y) * 0.7 + q.x, 12.0);
    c = mix(c, uCol2, tri * disc);
    float a = card * uAlpha; o = vec4(c * a, a); return;
  }
  if (uKind == 4) {
    // the phone's screen (the reference's 360 × 760 canvas, drawn here): gradient, island, the video, the ring, the bar
    vec2 p = vec2(vUv.x * 360.0, (1.0 - vUv.y) * 760.0);
    float inside = 1.0 - smoothstep(-1.0, 1.0, rrect(p - vec2(180.0, 380.0), vec2(180.0, 380.0), 46.0));
    vec3 c = mix(vec3(0.110, 0.075, 0.314), vec3(0.227, 0.145, 0.588), clamp((p.x / 360.0 + p.y / 760.0) / 1.1, 0.0, 1.0));
    c = mix(c, vec3(0.357, 0.239, 0.961), clamp(((p.x / 360.0 + p.y / 760.0) - 1.1) / 0.9, 0.0, 1.0));
    c = mix(c, vec3(0.0), 1.0 - smoothstep(-1.0, 1.0, rrect(p - vec2(180.0, 39.0), vec2(58.0, 17.0), 17.0)));
    // the header line ("Downloading" / "Saved") as a soft bar
    c = mix(c, vec3(0.95), (1.0 - smoothstep(-1.0, 1.0, rrect(p - vec2(180.0, 110.0), vec2(uDone > 0.5 ? 46.0 : 82.0, 10.0), 10.0))) * 0.9);
    // the video thumbnail
    float th = 1.0 - smoothstep(-1.0, 1.0, rrect(p - vec2(180.0, 238.0), vec2(140.0, 90.0), 24.0));
    vec3 tc = mix(vec3(1.0, 0.561, 0.780), vec3(0.545, 0.361, 0.965), clamp(((p.x - 40.0) / 280.0 + (p.y - 148.0) / 180.0) * 0.5, 0.0, 1.0));
    c = mix(c, tc, th);
    float play = 1.0 - smoothstep(29.0, 31.0, length(p - vec2(180.0, 238.0)));
    c = mix(c, vec3(0.95), play);
    // the progress ring
    vec2 rc = p - vec2(180.0, 470.0);
    float rr = abs(length(rc) - 82.0);
    float ringMask = 1.0 - smoothstep(7.0, 9.0, rr);
    float ang = fract(atan(rc.x, -rc.y) / (2.0 * PI));
    float fillTo = uDone > 0.5 ? 1.0 : uProg;
    vec3 ringC = uDone > 0.5 ? vec3(0.369, 0.914, 0.627) : mix(vec3(0.624, 0.953, 1.0), vec3(1.0), ang);
    c = mix(c, vec3(1.0), ringMask * 0.16);
    c = mix(c, ringC, ringMask * step(ang, fillTo));
    if (uDone > 0.5) {
      c = mix(c, vec3(0.133, 0.773, 0.369), 1.0 - smoothstep(51.0, 53.0, length(rc)));
      float ck = min(seg(rc, vec2(-22.0, 2.0), vec2(-5.0, 19.0)), seg(rc, vec2(-5.0, 19.0), vec2(25.0, -15.0)));
      c = mix(c, vec3(1.0), 1.0 - smoothstep(5.5, 7.5, ck));
    } else {
      // the percentage as a soft white bar that grows
      c = mix(c, vec3(1.0), (1.0 - smoothstep(-1.0, 1.0, rrect(rc - vec2(0.0, 0.0), vec2(14.0 + 26.0 * uProg, 14.0), 8.0))) * 0.95);
    }
    // the size line and the progress bar
    c = mix(c, vec3(0.8), (1.0 - smoothstep(-1.0, 1.0, rrect(p - vec2(180.0, 600.0), vec2(96.0, 7.0), 7.0))) * 0.6);
    float barX = 50.0 + 260.0 * (uDone > 0.5 ? 1.0 : uProg);
    float bar = 1.0 - smoothstep(-1.0, 1.0, rrect(p - vec2(180.0, 635.0), vec2(130.0, 5.0), 5.0));
    c = mix(c, vec3(1.0), bar * 0.18);
    c = mix(c, uDone > 0.5 ? vec3(0.369, 0.914, 0.627) : vec3(0.749, 0.965, 1.0), bar * step(p.x, barX));
    c = mix(c, vec3(1.0), (1.0 - smoothstep(-1.0, 1.0, rrect(p - vec2(180.0, 737.5), vec2(66.0, 3.5), 3.5))) * 0.85);
    o = vec4(c * inside, inside); return;
  }
  // lit: the reference's MeshPhysicalMaterial, its hemisphere + key + fill + rim + screen lights and studio reflections
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vW);
  if (dot(N, V) < 0.0) N = -N;
  float a = max(uRough * uRough, 0.002), ca = max(uCoatRough * uCoatRough, 0.002);
  vec3 diff = uCol * (1.0 - uMetal);
  vec3 F0 = mix(vec3(0.04), uCol, uMetal);
  vec3 c = diff / PI * mix(uGnd, uSky, 0.5 * N.y + 0.5);
  c += direct(N, V, uKeyD, uKeyC, diff, F0, a, ca);
  c += direct(N, V, uFillD, uFillC, diff, F0, a, ca);
  vec3 dr = uRimP - vW; float lr = length(dr); float wr = clamp(1.0 - pow(lr / 7.0, 4.0), 0.0, 1.0);
  c += direct(N, V, dr / lr, uRimC * wr * wr / max(pow(lr, 1.6), 0.01), diff, F0, a, ca);
  vec3 ds = uScrP - vW; float ls = length(ds); float ws = clamp(1.0 - pow(ls / 2.2, 4.0), 0.0, 1.0);
  c += direct(N, V, ds / ls, uScrC * ws * ws / max(pow(ls, 1.5), 0.01), diff, F0, a, ca);
  // image-based light: diffuse irradiance and the studio's reflection (Fresnel with roughness)
  float nv = max(dot(N, V), 0.0);
  vec3 R = reflect(-V, N);
  vec3 Fr = F0 + (max(vec3(1.0 - uRough), F0) - F0) * pow(1.0 - nv, 5.0);
  c += uEnv * (diff * studio(N, 1.0) * 0.9 + Fr * studio(R, uRough));
  if (uCoat > 0.0) { float Fc = 0.04 + 0.96 * pow(1.0 - nv, 5.0); c += uEnv * uCoat * Fc * studio(R, uCoatRough); }
  o = vec4(srgb(aces(c)) * uAlpha, uAlpha);
}`;

/* ───────────────────────── the renderer ───────────────────────── */

export interface RobotHandle {
  setDark(dark: boolean): void;
  /** play (true) or rest (false) — the hero rotation gives each 3D scene its turn */
  setActive(on: boolean): void;
  destroy(): void;
}
export interface RobotOptions {
  still: boolean;
  dark: boolean;
  active: boolean;
  onReady: () => void;
  /** the scene could not hold its frame rate and stopped for good */
  onTired?: () => void;
}

/** A renderer that draws on the CPU (no GPU): SwiftShader, llvmpipe, Microsoft Basic Render, "software". */
export const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/** The reference camera at (0.2, 0.35, 8.4), a little closer (fov 22, not 26) so the robot fills the box beside the words, aimed a touch higher than its (0.05, -0.1, 0) so the antenna keeps its room in the hop. */
// panned 0.7 to the left, so the robot sits at the right of its box and its phone — which swings left — never crosses
// "Create and earn." (the third line reaches into the box's left edge)
const PAN = -0.7;
const EYE: V3 = [0.2 + PAN, 0.35, 8.4];
const TARGET: V3 = [0.05 + PAN, 0.2, 0];
export const FOV = 22;

export function mountRobot(host: HTMLElement, opts: RobotOptions): RobotHandle | null {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  /* 🔴 NO GPU, NO ROBOT — the same rule as the wave (hero-wave.ts): software rendering is refused */
  const gl = canvas.getContext("webgl2", {
    antialias: true,
    alpha: true,
    premultipliedAlpha: true,
    depth: true,
    stencil: false,
    powerPreference: "low-power",
    preserveDrawingBuffer: false,
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;
  const info = gl.getExtension("WEBGL_debug_renderer_info") as { UNMASKED_RENDERER_WEBGL: number } | null;
  if (SOFTWARE_RENDERER.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? ""))) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const frameMs = coarse ? 1000 / 30 - 2 : 1000 / 60 - 2;
  const dprCap = coarse ? 1.5 : 2;
  const parallel = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;

  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);

  const R = buildRobot();
  let destroyed = false;
  let raf = 0;
  let visible = true;
  let active = opts.active;
  let dark = opts.dark;
  let ready = false;
  let tired = false;
  // the uniforms, looked up once
  type UName = "uVP" | "uM" | "uN" | "uV" | "uKind" | "uSize" | "uCam" | "uCol" | "uCol2" | "uRough" | "uMetal" | "uCoat" | "uCoatRough" | "uEnv" | "uAlpha" | "uSky" | "uGnd" | "uKeyD" | "uKeyC" | "uFillD" | "uFillC" | "uRimP" | "uRimC" | "uScrP" | "uScrC" | "uProg" | "uDone" | "uDark";
  const u = {} as Record<UName, WebGLUniformLocation | null>;
  type Draw = { part: Part; vao: WebGLVertexArrayObject; count: number; lin?: V3 };
  const draws: Draw[] = [];
  const view = new Float32Array(16);
  const projView = new Float32Array(16);
  const nm = new Float32Array(9);

  const setup = () => {
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    for (const n of Object.keys({ uVP: 0, uM: 0, uN: 0, uV: 0, uKind: 0, uSize: 0, uCam: 0, uCol: 0, uCol2: 0, uRough: 0, uMetal: 0, uCoat: 0, uCoatRough: 0, uEnv: 0, uAlpha: 0, uSky: 0, uGnd: 0, uKeyD: 0, uKeyC: 0, uFillD: 0, uFillC: 0, uRimP: 0, uRimC: 0, uScrP: 0, uScrC: 0, uProg: 0, uDone: 0, uDark: 0 }) as UName[]) {
      u[n] = gl.getUniformLocation(prog, n);
    }
    const loc = { aPos: gl.getAttribLocation(prog, "aPos"), aNor: gl.getAttribLocation(prog, "aNor"), aUv: gl.getAttribLocation(prog, "aUv") };
    const cache = new Map<Geo, { vao: WebGLVertexArrayObject; count: number }>();
    for (const part of R.parts) {
      let g = cache.get(part.geo);
      if (!g) {
        const vao = gl.createVertexArray()!;
        gl.bindVertexArray(vao);
        for (const [name, data, size] of [["aPos", part.geo.pos, 3], ["aNor", part.geo.nor, 3], ["aUv", part.geo.uv, 2]] as const) {
          const l = loc[name];
          if (l < 0) continue;
          const b = gl.createBuffer()!;
          gl.bindBuffer(gl.ARRAY_BUFFER, b);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
          gl.enableVertexAttribArray(l);
          gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0);
        }
        const ib = gl.createBuffer()!;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(part.geo.idx), gl.STATIC_DRAW);
        g = { vao, count: part.geo.idx.length };
        cache.set(part.geo, g);
      }
      draws.push({ part, vao: g.vao, count: g.count, lin: part.mat ? lin(MATS[part.mat].col) : undefined });
    }
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    applyLights();
    return true;
  };

  const n3 = (v: V3) => norm(v);
  const scale = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];
  const applyLights = () => {
    gl.useProgram(prog);
    gl.uniform3fv(u.uCam, EYE);
    // the reference: hemisphere (#fff / #b9a8ff, 0.75), key (#fff, 2.6) at (-3, 4.5, 5), fill (#c9d6ff, 0.6) at (4, 1, 3),
    // rim point (#a78bfa, 18, distance 7, decay 1.6) at (2.2, 1.6, -1.6); a touch dimmer in the dark theme
    const k = dark ? 0.85 : 1;
    gl.uniform3fv(u.uSky, scale(lin("#ffffff"), 0.75 * k));
    gl.uniform3fv(u.uGnd, scale(lin(dark ? "#5a4aa8" : "#b9a8ff"), 0.75 * k));
    gl.uniform3fv(u.uKeyD, n3([-3, 4.5, 5]));
    gl.uniform3fv(u.uKeyC, scale(lin("#ffffff"), 2.6 * k));
    gl.uniform3fv(u.uFillD, n3([4, 1, 3]));
    gl.uniform3fv(u.uFillC, scale(lin("#c9d6ff"), 0.6));
    gl.uniform3fv(u.uRimP, [2.2, 1.6, -1.6]);
    gl.uniform3fv(u.uRimC, scale(lin("#a78bfa"), 18));
    gl.uniform1f(u.uDark, dark ? 1 : 0);
  };

  const resize = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const aspect = w / h;
    const f = 1 / Math.tan((FOV / 2) * (Math.PI / 180));
    const near = 0.1, far = 50, nf = 1 / (near - far);
    const proj = new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
    const z = norm(sub(EYE, TARGET));
    const x = norm(cross([0, 1, 0], z));
    const y = cross(z, x);
    const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    view.set([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, EYE), -dot(y, EYE), -dot(z, EYE), 1]);
    mul(projView, proj, view);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(u.uVP, false, projView);
    gl.uniformMatrix4fv(u.uV, false, view);
  };

  const KIND: Record<Kind, number> = { lit: 0, basic: 1, halo: 2, card: 3, screen: 4, shadow: 5 };
  const frame = (T: number) => {
    const st = pose(R, T);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniform3fv(u.uScrP, st.screenLight);
    gl.uniform3fv(u.uScrC, scale(lin("#9d86ff"), st.screenI));
    gl.uniform1f(u.uProg, st.progress);
    gl.uniform1f(u.uDone, st.done ? 1 : 0);
    let blend = -1;
    // a material's numbers are sent only when the material changes (the merged parts share a handful)
    let lastMat: MatKey | null = null;
    for (const d of draws) {
      const p = d.part;
      if (!p.node.shown()) continue;
      const alpha = p.opacity ?? 1;
      if (alpha <= 0.002) continue;
      const kind = KIND[p.kind];
      // opaque lit / basic parts write depth; the see-through ones blend over them (halos add light)
      const mode = kind === 2 ? 2 : alpha < 1 || kind >= 3 ? 1 : 0;
      if (mode !== blend) {
        blend = mode;
        if (mode === 0) {
          gl.disable(gl.BLEND);
          gl.depthMask(true);
        } else {
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, mode === 2 ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
          gl.depthMask(false);
        }
        if (mode === 2 || kind >= 3) gl.disable(gl.CULL_FACE);
        else gl.enable(gl.CULL_FACE);
      }
      gl.uniform1i(u.uKind, kind);
      gl.uniformMatrix4fv(u.uM, false, p.node.world);
      gl.uniform1f(u.uAlpha, alpha);
      if (kind === 0) {
        gl.uniformMatrix3fv(u.uN, false, normalMat(nm, p.node.world));
        if (p.mat !== lastMat) {
          const m = MATS[p.mat!];
          lastMat = p.mat!;
          gl.uniform3fv(u.uCol, d.lin!);
          gl.uniform1f(u.uRough, m.rough);
          gl.uniform1f(u.uMetal, m.metal);
          gl.uniform1f(u.uCoat, m.coat);
          gl.uniform1f(u.uCoatRough, m.coatRough);
          gl.uniform1f(u.uEnv, m.env);
        }
      } else {
        lastMat = null;
        if (kind === 1) gl.uniformMatrix3fv(u.uN, false, normalMat(nm, p.node.world));
        gl.uniform3fv(u.uCol, p.col ?? [1, 1, 1]);
        if (p.col2) gl.uniform3fv(u.uCol2, p.col2);
        if (kind === 2) gl.uniform1f(u.uSize, p.size ?? 1);
      }
      gl.bindVertexArray(d.vao);
      gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);
  };

  const t0 = performance.now();
  let last = 0;
  let drawn = 0;
  let late = 0;
  const loop = (now: number) => {
    raf = 0;
    if (destroyed || tired || !active || !visible || document.hidden) return;
    if (now - last >= frameMs) {
      if (last && now - last < 1000) {
        drawn++;
        if (now - last > frameMs * 1.5 + 4) late++;
        if (drawn >= (coarse ? 60 : 120)) {
          if (late > drawn * 0.6) {
            tired = true;
            opts.onTired?.();
          }
          drawn = late = 0;
        }
      }
      last = now;
      frame((now - t0) / 1000);
      if (tired) return;
    }
    raf = requestAnimationFrame(loop);
  };
  const play = () => {
    if (!ready || opts.still || tired || raf || destroyed || !active || !visible || document.hidden) return;
    last = 0;
    raf = requestAnimationFrame(loop);
  };
  // the still frame: the happy moment, phone saved (the reference's reduced-motion frame, 4.2 s)
  const redrawStill = () => {
    if (ready && opts.still) frame(4.2);
  };

  const io = new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
    play();
  });
  const onVis = () => play();
  let resizeTimer = 0;
  let lastW = host.clientWidth;
  const ro = new ResizeObserver(() => {
    if (host.clientWidth === lastW) return;
    lastW = host.clientWidth;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (!ready) return;
      resize();
      redrawStill();
    }, 150);
  });
  const onLost = (e: Event) => {
    e.preventDefault();
    destroyed = true;
    canvas.remove();
  };
  canvas.addEventListener("webglcontextlost", onLost);

  const begin = () => {
    if (destroyed) return;
    if (!setup()) {
      canvas.remove();
      return;
    }
    window.setTimeout(first, 0);
  };
  const first = () => {
    if (destroyed) return;
    ready = true;
    resize();
    frame(opts.still ? 4.2 : 0);
    host.appendChild(canvas);
    requestAnimationFrame(() => {
      if (!destroyed) opts.onReady();
    });
    io.observe(host);
    ro.observe(host);
    document.addEventListener("visibilitychange", onVis);
    play();
  };
  if (parallel) {
    const poll = () => {
      if (destroyed) return;
      if (gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR)) begin();
      else window.setTimeout(poll, 50);
    };
    poll();
  } else begin();

  return {
    setDark(d: boolean) {
      if (d === dark) return;
      dark = d;
      if (!ready) return;
      applyLights();
      redrawStill();
    },
    setActive(on: boolean) {
      active = on;
      if (on) play();
      else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
