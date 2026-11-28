/**
 * The 3D brick wall behind the hero (owner, 2026-11-28, design/frenzsave-hero-bricks-3d.html: "I want everything
 * exactly … as 3d and realistic as in the reference but it should never over heat on small device or cause load or
 * slow the page speed").
 *
 * The design file draws it with Three.js: ~150 kB of library, a shadow map rendered every frame, and ~240 brick
 * matrices recomputed on the CPU 60 times a second — the recipe for a warm phone. This is the SAME scene — the same
 * rounded bricks, camera, lights, materials, water-drop ripple, glowing mortar and soft shadows, with the reference's
 * numbers — drawn by a ~10 kB hand-written WebGL2 renderer:
 *   · the ripple runs on the GPU (vertex shader); per frame the CPU sets six numbers and issues two draw calls;
 *   · shadows are traced analytically against the wall's known layout instead of a second shadow-map render pass;
 *   · 30 fps and a 1.5× pixel cap on touch devices (the 6 s ripple reads the same), 60 fps / 1.75× on a desktop;
 *   · only bricks the camera can see are drawn; it stops while off screen or in a background tab;
 *   · it is loaded by hero-fx.tsx with import() after the page has opened (load + an idle moment), shaders compile in
 *     parallel (KHR_parallel_shader_compile) so the main thread never waits on them; Reduce Motion, Data Saver and
 *     low-memory devices get one still frame and nothing more. No WebGL2 → the CSS ground stays, nothing breaks.
 */

type RGB = [number, number, number];

/** sRGB hex → linear (what Three.js does with `new Color("#…")`). */
export function lin(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as RGB;
}

/** The reference's look (light) and the same design in the dark theme. */
export const LOOK = {
  light: {
    mortar: "#d9d1f7",
    glow: "#8d6bff",
    hot: "#ffffff",
    shadow: "#2a1a6b",
    shadowK: 0.28,
    brickA: "#c7b8ff",
    brickB: "#b3cbff",
    sky: "#ffffff",
    ground: "#a996ff",
    hemi: 1.0,
    key: 2.1,
    g1: "#9b7bff",
    g1i: 14,
    g2: "#7aa6ff",
    g2i: 10,
  },
  dark: {
    mortar: "#1d1442",
    glow: "#7b5cff",
    hot: "#d6c9ff",
    shadow: "#030110",
    shadowK: 0.5,
    brickA: "#3a2f66",
    brickB: "#2d3566",
    sky: "#cfc6ff",
    ground: "#1a1238",
    hemi: 0.55,
    key: 1.35,
    g1: "#9b7bff",
    g1i: 8,
    g2: "#7aa6ff",
    g2i: 6,
  },
} as const;
export type Look = (typeof LOOK)["light"] | (typeof LOOK)["dark"];

/* ---------- the wall (the reference's layout) ---------- */
export const BW = 1.0;
export const BH = 0.46;
export const BD = 0.42;
export const GAP = 0.075;
const PX = BW + GAP;
const PY = BH + GAP;
const COLS = 11;
const ROWS = 20;
const WALL_W = COLS * PX;
const WALL_H = ROWS * PY;
/** One ripple, seconds; two fronts half a period apart. */
export const PERIOD = 6;
const SPAN = 8;
export const frontAt = (t: number, off: number) => -0.6 + ((t / PERIOD + off) % 1) * SPAN;

export interface WallBrick {
  x: number;
  y: number;
  h: number;
  g: number;
}

/**
 * Every brick of the reference wall, with its two per-brick random numbers (deterministic — the same wall every visit).
 * `halfW` widens it past the reference's 11 columns so a wide screen is bricks edge to edge, never a bare gradient.
 */
export function wallBricks(halfW = WALL_W / 2): WallBrick[] {
  const out: WallBrick[] = [];
  const reach = Math.max(halfW, WALL_W / 2) + PX;
  for (let r = 0; r < ROWS; r++) {
    const off = r % 2 ? PX / 2 : 0;
    const base = -WALL_W / 2 + off + PX / 2;
    for (let c = Math.ceil((-reach - base) / PX); c <= Math.floor((reach - base) / PX); c++) {
      const x = base + c * PX;
      const y = WALL_H / 2 - r * PY - PY / 2;
      let h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      h -= Math.floor(h);
      let g = Math.sin(x * 39.3 + y * 11.7) * 9631.7;
      g -= Math.floor(g);
      out.push({ x, y, h, g });
    }
  }
  return out;
}

/* ---------- camera (the reference's: fov 30, 7 units tall, slightly above) ---------- */
const FOV = 30;
const VIEW_H = 7;
const DIST = VIEW_H / 2 / Math.tan(((FOV / 2) * Math.PI) / 180);
const EYE: RGB = [0, 1.6, DIST];
const TARGET: RGB = [0, 0.35, 0];

/** Half the wall width this camera sees (with a margin for perspective and the lift). */
export const viewHalfWidth = (aspect: number) => (VIEW_H / 2) * aspect * 1.12 + 1.2;

/** Only the bricks this camera can see — a phone sees about half the reference wall, a desktop more than all of it. */
export function visibleBricks(aspect: number): WallBrick[] {
  const halfW = viewHalfWidth(aspect);
  return wallBricks(halfW).filter((b) => Math.abs(b.x) < halfW && b.y > -4.6 && b.y < 5.2);
}

function perspective(fovy: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan(((fovy / 2) * Math.PI) / 180);
  const nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
function lookAt(e: RGB, t: RGB): number[] {
  const sub = (a: RGB, b: RGB): RGB => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a: RGB): RGB => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const cross = (a: RGB, b: RGB): RGB => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: RGB, b: RGB) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = norm(sub(e, t));
  const x = norm(cross([0, 1, 0], z));
  const y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1];
}
function mul(a: number[], b: number[]): number[] {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
}

/** A rounded box (the reference's RoundedBoxGeometry 1 × 0.46 × 0.42, radius 0.06) — without the back face nobody sees. */
export function roundedBox(w: number, h: number, d: number, r: number, S: number) {
  const he = [w / 2, h / 2, d / 2];
  const coords = (e: number) => {
    const a: number[] = [];
    for (let i = 0; i <= S; i++) a.push(-e + (r * i) / S);
    for (let i = S; i >= 0; i--) a.push(e - (r * i) / S);
    return a;
  };
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (let a = 0; a < 3; a++) {
    for (const s of [1, -1]) {
      if (a === 2 && s === -1) continue;
      const u = (a + 1) % 3;
      const v = (a + 2) % 3;
      const cu = coords(he[u]!);
      const cv = coords(he[v]!);
      const base = pos.length / 3;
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
            nor.push(n[i]! / l);
            pos.push(q[i]! + (n[i]! / l) * r);
          }
        }
      }
      const W = cu.length;
      for (let j = 0; j < cv.length - 1; j++) {
        for (let i = 0; i < W - 1; i++) {
          const k = base + j * W + i;
          idx.push(k, k + 1, k + W, k + 1, k + W + 1, k + W);
        }
      }
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint16Array(idx) };
}

/** Brick colours: lilac → blue across the wall, a whisper of hue/lightness per brick (the reference's offsetHSL). */
function brickColours(list: WallBrick[], look: Look, span: number): Float32Array {
  const A = lin(look.brickA);
  const B = lin(look.brickB);
  const out = new Float32Array(list.length * 3);
  list.forEach((b, i) => {
    const k = Math.min(1, Math.max(0, (b.x + span) / (2 * span)));
    let [r, g, bl] = [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k];
    // to HSL, nudge, back
    const mx = Math.max(r, g, bl);
    const mn = Math.min(r, g, bl);
    let hh = 0;
    let ss = 0;
    let ll = (mx + mn) / 2;
    if (mx !== mn) {
      const dd = mx - mn;
      ss = ll > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
      hh = mx === r ? (g - bl) / dd + (g < bl ? 6 : 0) : mx === g ? (bl - r) / dd + 2 : (r - g) / dd + 4;
      hh /= 6;
    }
    hh = (((hh + (b.g - 0.5) * 0.012) % 1) + 1) % 1;
    ll = Math.min(1, Math.max(0, ll + (b.h - 0.5) * 0.04));
    const q2 = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
    const p2 = 2 * ll - q2;
    const hue = (t: number) => {
      const x = ((t % 1) + 1) % 1;
      return x < 1 / 6 ? p2 + (q2 - p2) * 6 * x : x < 0.5 ? q2 : x < 2 / 3 ? p2 + (q2 - p2) * (2 / 3 - x) * 6 : p2;
    };
    if (ss === 0) r = g = bl = ll;
    else [r, g, bl] = [hue(hh + 1 / 3), hue(hh), hue(hh - 1 / 3)];
    out.set([r, g, bl], i * 3);
  });
  return out;
}

/* ---------- shaders ---------- */
const COMMON = `
#define PX ${PX.toFixed(4)}
#define PY ${PY.toFixed(4)}
#define WW ${WALL_W.toFixed(4)}
#define WH ${WALL_H.toFixed(4)}
uniform float uF1, uF2;
const vec2 C = vec2(0.0, 0.6);
float rip(float d, float f) {
  float u = d - f; float k = u / 1.35;
  return cos(u * 3.4) * exp(-k * k) * min(1.0, (f + 0.6) / 0.8) / (1.0 + 0.32 * max(f, 0.0));
}
float field(float d) { return rip(d, uF1) + 0.8 * rip(d, uF2); }
float liftOf(vec2 c, float amp) { float h = field(max(length(c - C), 1e-4)); return (h > 0.0 ? h * 0.85 : h * 0.28) * amp; }
`;
const FRAG_COMMON = `
uniform vec3 uL;
// the brick cell under q: its centre, and how far q is inside its footprint (soft edge)
vec3 cellAt(vec2 q, float soft) {
  float r = floor((WH * 0.5 - q.y) / PY);
  float off = mod(r, 2.0) > 0.5 ? PX * 0.5 : 0.0;
  float c = floor((q.x + WW * 0.5 - off) / PX);
  vec2 ctr = vec2(-WW * 0.5 + c * PX + off + PX * 0.5, WH * 0.5 - r * PY - PY * 0.5);
  vec2 e = vec2(${(BW / 2).toFixed(3)}, ${(BH / 2).toFixed(3)}) - abs(q - ctr);
  return vec3(ctr, smoothstep(-soft, soft, min(e.x, e.y)));
}
// a ray toward the key light: is a (lifted) brick slab in the way at the sampled heights?
float shadowAt(vec3 P, vec2 own, float z0, float dzStep, int n) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= n) break;
    float z = z0 + float(i) * dzStep;
    float dz = z - P.z;
    if (dz <= 0.0) continue;
    vec3 cl = cellAt(P.xy + uL.xy * (dz / uL.z), 0.035);
    if (distance(cl.xy, own) < 0.1) continue;
    float slab = 1.0 - smoothstep(${(BD / 2 - 0.04).toFixed(3)}, ${(BD / 2 + 0.03).toFixed(3)}, abs(z - liftOf(cl.xy, 1.0)));
    s = max(s, cl.z * slab);
  }
  return s;
}
vec3 aces(vec3 c) {
  c *= 1.0 / 0.6;
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  vec3 a = c * (c + 0.0245786) - 0.000090537;
  vec3 b = c * (0.983729 * c + 0.4329510) + 0.238081;
  c = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * (a / b);
  return clamp(c, 0.0, 1.0);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
`;

const BRICK_VS = `#version 300 es
precision highp float;
${COMMON}
in vec3 aPos; in vec3 aNor; in vec4 aInst; in vec3 aCol;
uniform mat4 uVP;
out vec3 vW; out vec3 vN; out vec3 vCol; out vec2 vCen;
mat3 rx(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 ry(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rz(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
void main() {
  vec2 dd = aInst.xy - C; float d = max(length(dd), 1e-4); vec2 n = dd / d;
  float amp = 0.85 + aInst.z * 0.3;
  float h = field(d);
  float slope = (field(d + 0.05) - field(d - 0.05)) / 0.1 * amp * 0.35;
  float bump = min(1.0, abs(h));
  float lift = (h > 0.0 ? h * 0.85 : h * 0.28) * amp;
  float spread = -slope * 0.04;
  vec3 p = vec3(aInst.x + n.x * spread + (aInst.w - 0.5) * 0.05 * bump, aInst.y + n.y * spread + (aInst.z - 0.5) * 0.05 * bump, lift);
  mat3 R = rx(n.y * slope * 0.5) * ry(-n.x * slope * 0.5) * rz((aInst.w - 0.5) * 0.08 * bump);
  vW = R * aPos + p; vN = R * aNor; vCol = aCol; vCen = aInst.xy;
  gl_Position = uVP * vec4(vW, 1.0);
}`;

const BRICK_FS = `#version 300 es
precision highp float;
${COMMON}
${FRAG_COMMON}
in vec3 vW; in vec3 vN; in vec3 vCol; in vec2 vCen;
uniform vec3 uCam, uKey, uSky, uGnd, uP1, uC1, uP2, uC2;
out vec4 o;
const float PI = 3.14159265;
vec3 lit(vec3 N, vec3 V, vec3 L, vec3 alb, float a) {
  vec3 H = normalize(L + V);
  float nl = max(dot(N, L), 0.0), nv = max(abs(dot(N, V)), 1e-4), nh = max(dot(N, H), 0.0), vh = max(dot(V, H), 0.0);
  float a2 = a * a; float dd = nh * nh * (a2 - 1.0) + 1.0; float D = a2 / (PI * dd * dd);
  float gv = nl * sqrt(a2 + (1.0 - a2) * nv * nv), gl = nv * sqrt(a2 + (1.0 - a2) * nl * nl);
  float F = 0.04 + 0.96 * pow(1.0 - vh, 5.0);
  return nl * (alb / PI + vec3(F * (0.5 / max(gv + gl, 1e-6)) * D));
}
float fall(float l) { float x = l / 5.0; x = clamp(1.0 - x * x * x * x, 0.0, 1.0); return x * x / max(pow(l, 1.6), 0.01); }
void main() {
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vW);
  float a = 0.38 * 0.38;
  vec3 c = vCol / PI * mix(uGnd, uSky, 0.5 * N.y + 0.5);
  c += uKey * lit(N, V, uL, vCol, a) * (1.0 - shadowAt(vW, vCen, vW.z + 0.05, 0.14, 3));
  vec3 d1 = uP1 - vW; float l1 = length(d1); c += uC1 * fall(l1) * lit(N, V, d1 / l1, vCol, a);
  vec3 d2 = uP2 - vW; float l2 = length(d2); c += uC2 * fall(l2) * lit(N, V, d2 / l2, vCol, a);
  o = vec4(srgb(aces(c)), 1.0);
}`;

const MORTAR_VS = `#version 300 es
precision highp float;
in vec2 aPos;
uniform mat4 uVP;
out vec2 vP;
void main() { vP = aPos; gl_Position = uVP * vec4(aPos, ${(-BD / 2 - 0.16).toFixed(3)}, 1.0); }`;

const MORTAR_FS = `#version 300 es
precision highp float;
${COMMON}
${FRAG_COMMON}
in vec2 vP;
uniform vec3 uBase, uGlow, uHot, uShad; uniform float uShK;
out vec4 o;
void main() {
  float d = length(vP - C);
  float b = clamp(abs(rip(d, uF1)) + abs(rip(d, uF2)) * 0.8, 0.0, 1.0);
  vec3 c = mix(uBase, uGlow, min(1.0, b * 1.3));
  c = mix(c, uHot, b * b * b * 0.55);
  // the reference's shadow catcher: lifted bricks throw a soft shadow on the wall behind
  float s = shadowAt(vec3(vP, ${(-BD / 2 - 0.15).toFixed(3)}), vec2(1e4), -0.16, 0.24, 4);
  o = vec4(mix(srgb(c), srgb(aces(uShad)), uShK * s), 1.0);
}`;

/* ---------- the renderer ---------- */
export interface WallHandle {
  setDark(dark: boolean): void;
  destroy(): void;
}

export interface WallOptions {
  /** one still frame only (Reduce Motion, Data Saver, a low-memory device) */
  still: boolean;
  dark: boolean;
  /** called once the first frame is on screen — the component fades the canvas in */
  onReady: () => void;
}

/** A renderer that draws on the CPU (no GPU): SwiftShader, llvmpipe, Microsoft Basic Render, "software". */
export const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;
function softwareRenderer(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension("WEBGL_debug_renderer_info") as { UNMASKED_RENDERER_WEBGL: number } | null;
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
  return SOFTWARE_RENDERER.test(name);
}

export function mountBrickWall(host: HTMLElement, opts: WallOptions): WallHandle | null {
  const canvas = document.createElement("canvas");
  /*
    🔴 NO GPU, NO WALL (measured 2026-11-28, headless Chrome at 4× CPU — how Lighthouse / PageSpeed run): drawn in
    software (SwiftShader) the start-up was a 1 s main-thread task and every frame another ~390 ms. So the browser must
    refuse the context when it would draw in software (failIfMajorPerformanceCaveat), and a software renderer that slips
    through is refused by name — the CSS ground stays, nothing is drawn.
  */
  const gl = canvas.getContext("webgl2", {
    antialias: true,
    alpha: false,
    depth: true,
    stencil: false,
    powerPreference: "low-power",
    preserveDrawingBuffer: false,
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;
  if (softwareRenderer(gl)) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const frameMs = coarse ? 1000 / 30 - 2 : 1000 / 60 - 2;
  const dprCap = coarse ? 1.5 : 1.75;
  const parallel = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;

  const program = (vs: string, fs: string) => {
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return p;
  };
  const brickP = program(BRICK_VS, BRICK_FS);
  const mortarP = program(MORTAR_VS, MORTAR_FS);

  let destroyed = false;
  let raf = 0;
  let visible = true;
  let dark = opts.dark;
  let count = 0;
  let aspect = 1;
  let ready = false;

  const brickVao = gl.createVertexArray()!;
  const mortarVao = gl.createVertexArray()!;
  const instBuf = gl.createBuffer()!;
  const mortarBuf = gl.createBuffer()!;
  const colBuf = gl.createBuffer()!;
  let shown: WallBrick[] = [];
  const box = roundedBox(BW, BH, BD, 0.06, 2);
  const U = (p: WebGLProgram) => (n: string) => gl.getUniformLocation(p, n);
  // the per-frame uniforms, looked up once (a lookup is a round trip to the GPU process)
  let fu: Record<"bF1" | "bF2" | "bP1" | "bP2" | "mF1" | "mF2", WebGLUniformLocation | null> | null = null;

  const setup = () => {
    // a shader that failed to build: say nothing, draw nothing — the CSS ground stays
    if (!gl.getProgramParameter(brickP, gl.LINK_STATUS) || !gl.getProgramParameter(mortarP, gl.LINK_STATUS)) return false;
    gl.bindVertexArray(brickVao);
    const attr = (p: WebGLProgram, name: string, data: Float32Array | null, buf: WebGLBuffer, size: number, divisor: number) => {
      const loc = gl.getAttribLocation(p, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      if (loc < 0) return;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(loc, divisor);
    };
    attr(brickP, "aPos", box.pos, gl.createBuffer()!, 3, 0);
    attr(brickP, "aNor", box.nor, gl.createBuffer()!, 3, 0);
    attr(brickP, "aInst", null, instBuf, 4, 1);
    attr(brickP, "aCol", null, colBuf, 3, 1);
    const ib = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, box.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(mortarVao);
    attr(mortarP, "aPos", null, mortarBuf, 2, 0);
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    const b = U(brickP);
    const m = U(mortarP);
    fu = { bF1: b("uF1"), bF2: b("uF2"), bP1: b("uP1"), bP2: b("uP2"), mF1: m("uF1"), mF2: m("uF2") };
    return true;
  };

  const L = (() => {
    const l = Math.hypot(-4, 6, 9);
    return [-4 / l, 6 / l, 9 / l] as RGB;
  })();
  const applyLook = () => {
    const k = dark ? LOOK.dark : LOOK.light;
    const scale = (c: RGB, s: number): RGB => [c[0] * s, c[1] * s, c[2] * s];
    gl.useProgram(brickP);
    const b = U(brickP);
    gl.uniform3fv(b("uL"), L);
    gl.uniform3fv(b("uCam"), EYE);
    gl.uniform3fv(b("uKey"), scale(lin("#ffffff"), k.key));
    gl.uniform3fv(b("uSky"), scale(lin(k.sky), k.hemi));
    gl.uniform3fv(b("uGnd"), scale(lin(k.ground), k.hemi));
    gl.uniform3fv(b("uC1"), scale(lin(k.g1), k.g1i));
    gl.uniform3fv(b("uC2"), scale(lin(k.g2), k.g2i));
    gl.useProgram(mortarP);
    const m = U(mortarP);
    gl.uniform3fv(m("uL"), L);
    gl.uniform3fv(m("uBase"), lin(k.mortar));
    gl.uniform3fv(m("uGlow"), lin(k.glow));
    gl.uniform3fv(m("uHot"), lin(k.hot));
    gl.uniform3fv(m("uShad"), lin(k.shadow));
    gl.uniform1f(m("uShK"), k.shadowK);
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, brickColours(shown, k, Math.max(WALL_W / 2, viewHalfWidth(aspect))), gl.STATIC_DRAW);
  };

  const resize = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    aspect = w / h;
    const vp = new Float32Array(mul(perspective(FOV, aspect, 0.1, 100), lookAt(EYE, TARGET)));
    for (const p of [brickP, mortarP]) {
      gl.useProgram(p);
      gl.uniformMatrix4fv(U(p)("uVP"), false, vp);
    }
    shown = visibleBricks(aspect);
    count = shown.length;
    const inst = new Float32Array(count * 4);
    shown.forEach((b, i) => inst.set([b.x, b.y, b.h, b.g], i * 4));
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, inst, gl.STATIC_DRAW);
    // the wall behind (the mortar) always fills the view
    const mw = Math.max(WALL_W / 2, viewHalfWidth(aspect)) + 2;
    const mh = WALL_H / 2 + 2;
    gl.bindBuffer(gl.ARRAY_BUFFER, mortarBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-mw, -mh, mw, -mh, -mw, mh, mw, mh]), gl.STATIC_DRAW);
    applyLook();
  };

  const frame = (t: number) => {
    if (!fu) return;
    const f1 = frontAt(t, 0);
    const f2 = frontAt(t, 0.5);
    const a1 = t * 0.9;
    const r1 = Math.max(f1, 0);
    const r2 = Math.max(f2, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // bricks first (they cover most of the frame), then the mortar behind them — the depth test skips what is hidden
    gl.useProgram(brickP);
    gl.uniform1f(fu.bF1, f1);
    gl.uniform1f(fu.bF2, f2);
    gl.uniform3f(fu.bP1, Math.cos(a1) * r1, 0.6 + Math.sin(a1) * r1, 0.9);
    gl.uniform3f(fu.bP2, Math.cos(a1 + Math.PI) * r2, 0.6 + Math.sin(a1 + Math.PI) * r2, 0.9);
    gl.bindVertexArray(brickVao);
    gl.drawElementsInstanced(gl.TRIANGLES, box.idx.length, gl.UNSIGNED_SHORT, 0, count);
    gl.useProgram(mortarP);
    gl.uniform1f(fu.mF1, f1);
    gl.uniform1f(fu.mF2, f2);
    gl.bindVertexArray(mortarVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  };

  const t0 = performance.now();
  let last = 0;
  /*
    The device's own verdict: if it cannot hold the frame rate (most of 2 s of frames late by half again), the wall
    stops where it is — a still 3D wall, never a phone working hard to keep up.
  */
  let drawn = 0;
  let late = 0;
  let tired = false;
  const loop = (now: number) => {
    raf = 0;
    if (destroyed || tired || !visible || document.hidden) return;
    if (now - last >= frameMs) {
      if (last && now - last < 1000) {
        drawn++;
        if (now - last > frameMs * 1.5 + 4) late++;
        if (drawn >= (coarse ? 60 : 120)) {
          if (late > drawn * 0.6) tired = true;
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
    if (!ready || opts.still || tired || raf || destroyed || !visible || document.hidden) return;
    last = 0;
    raf = requestAnimationFrame(loop);
  };
  const redrawStill = () => {
    if (ready && opts.still) frame(1.2);
  };

  const io = new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
    play();
  });
  const onVis = () => play();
  let resizeTimer = 0;
  let lastW = host.clientWidth;
  const ro = new ResizeObserver(() => {
    // the phone's bar sliding changes the height of nothing here; only a new width needs a new frame size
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
    // the first frame in its own task — the start-up never becomes one long block of main-thread work
    window.setTimeout(first, 0);
  };
  const first = () => {
    if (destroyed) return;
    ready = true;
    resize();
    frame(opts.still ? 1.2 : 0);
    host.insertBefore(canvas, host.firstChild);
    // the frame above is presented on the next paint; fade in after it
    requestAnimationFrame(() => {
      if (!destroyed) opts.onReady();
    });
    io.observe(host);
    ro.observe(host);
    document.addEventListener("visibilitychange", onVis);
    play();
  };

  // wait for the shaders without blocking the main thread
  if (parallel) {
    const poll = () => {
      if (destroyed) return;
      const done = [brickP, mortarP].every((p) => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR));
      if (done) begin();
      else window.setTimeout(poll, 50);
    };
    poll();
  } else begin();

  return {
    setDark(d: boolean) {
      if (d === dark) return;
      dark = d;
      if (!ready) return;
      applyLook();
      if (opts.still) redrawStill();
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
