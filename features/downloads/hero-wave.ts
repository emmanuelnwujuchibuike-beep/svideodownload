/**
 * The sound-wave hero (owner, 2026-11-29, design/frenzsave-hero-wave.html: "remove the brick hero animation and replace
 * with the wave hero animation exactly … it should fade in smoothly without much notice and without consuming gpu").
 *
 * The design's own scene, its shader number for number: a deep lilac sky with soft nebulae and faint stars, three silk
 * ribbons made of fine strands flowing across (a wide magenta sheet tapering to a thin bright tip, a violet one opening
 * the other way, a slim blue-edged one curving up), drifting sparkles, a glowing horizon and a 3D grid floor. One
 * fragment shader, one draw call, no textures, no library.
 *
 * Kept cool:
 *   · the CPU sets a few numbers and draws once per frame — the whole picture is the shader;
 *   · 30 fps on touch devices, and a capped pixel density (1.25× on a phone — the scene is soft light, it needs no 3×);
 *   · it draws only on its turn (the robot rests it), only on screen, only in a visible tab; a device that cannot hold
 *     its frame rate stops on a still frame; no GPU (a software renderer) → nothing is drawn, the CSS sky stays.
 */

/* the design's shader (design/frenzsave-hero-wave.html), as GLSL ES 3.0 */
export const WAVE_FS = `#version 300 es
precision highp float;
uniform vec2 R; uniform float T; uniform float CY; uniform float HZ; uniform float S; uniform float E; uniform float F;
out vec4 o;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void edges(float x,float t,float id,out float tp,out float bt){
 float c,hw,sk;
 if(id<.5){
  c=CY+S*(.2*(.45-x)-.06+.09*sin(x*3.1+t*.33)+.035*sin(x*6.+t*.5));
  hw=S*(.46*pow(1.-smoothstep(0.,.86,x),1.35)+.004)*(.88+.12*sin(t*.37));
  sk=.28*sin(x*3.6-t*.42);
 }else if(id<1.5){
  c=CY+S*(-.5+.82*x+.09*sin(x*2.6-t*.31+1.));
  hw=S*(.36*pow(smoothstep(.02,.72,x),1.6)*(1.-.55*smoothstep(.8,1.05,x))+.004)*(.9+.1*sin(t*.33+1.));
  sk=-.22*sin(x*2.9+t*.36);
 }else{
  float u=max(x-.3,0.);
  c=CY+S*(-.12+1.5*u*u+.05*sin(x*3.+t*.4));
  hw=S*(.1*smoothstep(.3,.75,x)+.003);
  sk=.0;
 }
 tp=c+hw*(1.+sk); bt=c-hw*(1.-sk);
}
vec3 ribbon(vec3 col,vec2 uv,float px,float t,float id){
 float tp,bt; edges(uv.x,t,id,tp,bt);
 float wd=max(tp-bt,.0001), mid=(tp+bt)*.5;
 vec3 cLo=id<.5?vec3(.52,.2,.92):(id<1.5?vec3(.36,.24,.9):vec3(.3,.45,1.));
 vec3 cHi=id<.5?vec3(.95,.5,1.):(id<1.5?vec3(.72,.45,1.):vec3(.6,.85,1.));
 float N=id<.5?44.:(id<1.5?30.:14.);
 float thin=1.-smoothstep(1.5*px,10.*px,wd);
 col+=mix(cHi,vec3(1.),.4)*exp(-abs(uv.y-mid)/(1.4*px))*thin*.9;
 col+=cHi*exp(-abs(uv.y-mid)/(9.*px))*thin*.25;
 col+=mix(cLo,cHi,.5)*exp(-max(0.,max(uv.y-tp,bt-uv.y))/(26.*px))*.07*(1.-thin);
 if(uv.y>bt-px&&uv.y<tp+px){
  float v=clamp((uv.y-bt)/wd,0.,1.);
  vec3 rc=mix(cLo,cHi,v);
  float sp=wd/(N-1.); float k=v*(N-1.);
  float dv=abs(fract(k+.5)-.5)*sp;
  float strand=1.-smoothstep(.3*px,1.05*px,dv);
  float dense=smoothstep(1.4*px,4.*px,sp);
  float flow=.5+.5*sin(uv.x*11.-t*2.+k*.22);
  float sheet=(id<1.5?.08:.05)+.2*pow(v,1.6)+.14*exp(-pow((v-.72)/.12,2.));
  col=mix(col,rc,sheet);
  col+=rc*strand*dense*(.18+.3*flow)*(.35+.65*v);
  col+=rc*(1.-dense)*.3;
 }
 vec3 ec=id<.5?vec3(1.,.75,1.):(id<1.5?vec3(.75,.6,1.):vec3(.55,.85,1.));
 float e=id<1.5?tp:bt;
 col+=ec*(exp(-abs(uv.y-e)/(1.2*px))*.75+exp(-abs(uv.y-e)/(7.*px))*.18)*(1.-thin)*smoothstep(0.,.25,uv.x);
 vec2 g=vec2(uv.x*(R.x/R.y),uv.y)*64.+vec2(t*(.8+.4*id),0.); float hh=h2(floor(g)+id*17.);
 if(hh>.94&&uv.y<tp+S*.12&&uv.y>bt-S*.12){vec2 sf=fract(g)-.5; col+=vec3(1.,.9,1.)*smoothstep(.1,0.,length(sf))*(.3+.3*sin(t*3.+hh*60.));}
 return col;
}
void main(){
 vec2 uv=gl_FragCoord.xy/R; float px=1./R.y;
 vec3 col=mix(vec3(.25,.15,.6),vec3(.08,.04,.22),smoothstep(HZ,1.,uv.y));
 col+=vec3(.45,.3,.95)*.28*exp(-pow(length((uv-vec2(.9,.92))*vec2(1.,1.3)),2.)*5.);
 col+=vec3(.35,.45,1.)*.18*exp(-pow(length((uv-vec2(.05,.7))*vec2(1.,1.4)),2.)*6.);
 col+=vec3(.6,.45,1.)*exp(-abs(uv.y-HZ)*38.)*.6+vec3(.5,.35,1.)*exp(-abs(uv.y-HZ)*9.)*.22;
 vec2 g=uv*vec2(R.x/R.y,1.)*52.; float st=h2(floor(g)); vec2 sf=fract(g)-.5;
 if(uv.y>HZ+.03&&st>.972){col+=vec3(.85,.82,1.)*smoothstep(.12,0.,length(sf))*(.22+.22*sin(T*1.4+st*50.));}
 if(uv.y<HZ){
  float dy=HZ-uv.y; float z=.075/max(dy,.0008);
  float gx=(uv.x-.5)*z*4.2, gz=z*1.15+T*.3;
  float dx=.5-abs(fract(gx)-.5), dz=.5-abs(fract(gz)-.5);
  float wx=min(.5,.018*z+.022), wz=min(.5,.0025*z*z+.028);
  float lx=1.-smoothstep(0.,wx,dx), lz=1.-smoothstep(0.,wz,dz);
  float fade=smoothstep(0.,.08,dy)*(1.-smoothstep(4.,14.,z)*.85);
  col=mix(col,vec3(.12,.06,.32),smoothstep(0.,.07,dy)*.5);
  col+=vec3(.6,.5,1.)*max(lx*.85,lz)*fade*.6;
 }
 col=ribbon(col,uv,px,T,1.);
 col=ribbon(col,uv,px,T,0.);
 col=ribbon(col,uv,px,T,2.);
 col=mix(col,vec3(.08,.04,.22),smoothstep(1.-E-F,1.-E,uv.y));
 o=vec4(col,1.);
}`;

const WAVE_VS = `#version 300 es
in vec2 a;
void main(){gl_Position=vec4(a,0.,1.);}`;

/**
 * Where the ribbons flow, in CSS px below the lede's bottom edge (negative = above it). The design measures from the
 * lede too (ribbons 94 px below it, the horizon 108 px, 150 px of ribbon scale), but here the paste box stays where it
 * is (owner, 2026-11-29: "keep box fixed"), and the ribbons flow up under the headline, behind the lede ("take the wave
 * animation up from the paste box … up more under the hero text"); the horizon and the grid fill the gap above the box.
 */
export const RIBBON_BELOW_LEDE = -30;
export const HORIZON_BELOW_LEDE = 8;
/**
 * A wide screen (640 px and up): the paste box is only the middle column, so the ribbons flow just above it and stay in
 * view beside it — stretched across a laptop's width behind the small lede, they washed the words out.
 */
export const WIDE_FROM = 640;
export const RIBBON_BELOW_LEDE_WIDE = 34;
export const HORIZON_BELOW_LEDE_WIDE = 40;
export const RIBBON_SCALE = 118;
/**
 * The top of the sky melts into exactly its darkest colour (#140a38 = the shader's vec3(.08,.04,.22)) over this many CSS
 * px (owner, 2026-11-29, an iPhone screenshot: "on Browser the safe area isn't the same with the hero"). In a browser tab
 * the status-bar strip above the page is the browser's, painted in the page's theme-color — #140a38 — and the nebula and
 * stars at the very top made the first row lighter than the strip, a visible seam. The design's picture is unchanged
 * below it.
 */
export const TOP_SEAM = 56;
/**
 * 2026-11-29 (owner: "the safe area theme doesn't rotate also with the hero"): the status-bar strip and the top bar
 * now carry the hero's top colour as a SOLID background (globals.css), so whatever the browser copies the strip's
 * colour from — theme-color on older Safari, the fixed top bar on Safari 26 — it changes with each turn. Under that bar
 * the sky is perfectly flat (E = the bar's measured height), then it fades into the design over FADE px, so the solid
 * bar shows no edge.
 */
/** @deprecated the fade now spans the bar's own lower 55% (see place()) — kept for the comment above. */
export const FADE = 40;

/** The design's reduced-motion frame. */
export const STILL_T = 2.0;

/** A renderer that draws on the CPU (no GPU): SwiftShader, llvmpipe, Microsoft Basic Render, "software". */
export const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;

export interface WaveHandle {
  setDark(dark: boolean): void;
  setActive(on: boolean): void;
  destroy(): void;
}
export interface WaveOptions {
  still: boolean;
  active: boolean;
  /** the hero's words: the ribbons are placed under the lede */
  lede: () => HTMLElement | null;
  onReady: () => void;
}

export function mountWave(host: HTMLElement, opts: WaveOptions): WaveHandle | null {
  const canvas = document.createElement("canvas");
  /* 🔴 NO GPU, NO WAVE — software rendering is refused (it measured ~1 s to start and ~390 ms a frame for the wall) */
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    depth: false,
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
  const dprCap = coarse ? 1.25 : 1.5;
  const parallel = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;

  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, WAVE_VS], [gl.FRAGMENT_SHADER, WAVE_FS]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);

  let destroyed = false;
  let raf = 0;
  let visible = true;
  let active = opts.active;
  let ready = false;
  let tired = false;
  let u: Record<"R" | "T" | "CY" | "HZ" | "S" | "E" | "F", WebGLUniformLocation | null> | null = null;
  // the design's place(): fractions of the canvas height, from the bottom
  let CY = 0.35;
  let HZ = 0.22;
  let SC = 0.27;
  let EDGE = 0.1;
  let FADE_F = 0.08;

  const setup = () => {
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    const b = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    u = { R: gl.getUniformLocation(prog, "R"), T: gl.getUniformLocation(prog, "T"), CY: gl.getUniformLocation(prog, "CY"), HZ: gl.getUniformLocation(prog, "HZ"), S: gl.getUniformLocation(prog, "S"), E: gl.getUniformLocation(prog, "E"), F: gl.getUniformLocation(prog, "F") };
    return true;
  };

  const place = () => {
    const f = host.getBoundingClientRect();
    const l = opts.lede()?.getBoundingClientRect();
    const H = f.height || 1;
    const ledeBottom = l ? l.bottom - f.top : H * 0.55;
    const wide = host.clientWidth >= WIDE_FROM;
    CY = 1 - (ledeBottom + (wide ? RIBBON_BELOW_LEDE_WIDE : RIBBON_BELOW_LEDE)) / H;
    HZ = 1 - (ledeBottom + (wide ? HORIZON_BELOW_LEDE_WIDE : HORIZON_BELOW_LEDE)) / H;
    SC = RIBBON_SCALE / H;
    // the top bar's real bottom edge (status-bar inset included in the installed app), at least TOP_SEAM
    const bar = document.querySelector<HTMLElement>(".fz-cover-bar, [data-app-topbar]")?.getBoundingClientRect();
    const barPx = bar ? Math.min(220, Math.max(TOP_SEAM, bar.bottom - f.top)) : TOP_SEAM;
    // flat for the bar's top 45%, faded out by its bottom edge — the same span as the bar's own fade (globals.css),
    // so the night stops at the header instead of running below it (owner, 2026-11-29)
    EDGE = (barPx * 0.45) / H;
    FADE_F = (barPx * 0.55) / H;
  };
  const resize = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    place();
  };

  const frame = (t: number) => {
    if (!u) return;
    gl.uniform2f(u.R, canvas.width, canvas.height);
    gl.uniform1f(u.T, t);
    gl.uniform1f(u.CY, CY);
    gl.uniform1f(u.HZ, HZ);
    gl.uniform1f(u.S, SC);
    gl.uniform1f(u.E, EDGE);
    gl.uniform1f(u.F, FADE_F);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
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
    if (!ready || opts.still || tired || raf || destroyed || !active || !visible || document.hidden) return;
    last = 0;
    raf = requestAnimationFrame(loop);
  };
  const redrawStill = () => {
    if (ready && opts.still) frame(STILL_T);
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
    // the first frame in its own task — the start-up never becomes one long block of main-thread work
    window.setTimeout(first, 0);
  };
  const first = () => {
    if (destroyed) return;
    ready = true;
    resize();
    frame(opts.still ? STILL_T : 0);
    host.insertBefore(canvas, host.firstChild);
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
    // the design is one night scene in both themes
    setDark() {},
    setActive(on: boolean) {
      active = on;
      if (on) {
        // the words may have settled (fonts) since the last turn
        place();
        play();
      } else if (raf) {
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
