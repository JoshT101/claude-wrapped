// One frame at time t, drawn the same way for live playback and for export.
// bg.js draws the heat-map field on a tiny canvas of its own (108×192). This file scales it up
// softly, keeps it to the slide's edges with a mask, adds grain over a #202020 base, then draws the
// layers (text, bars, card faces) on top with a GPU blur and, for the card, a 3D turn.
import { timeline } from './slides.js';
import { buildSlide, buildChrome, FOILS } from './slide-art.js';
import { FONT_WIDE, FONT_FIGURES, FONT_TEXT, FONT_LOGO } from './config.js';
import { W, H, uploadCanvas } from './layers.js';

const VS = `#version 300 es
in vec2 a; out vec2 vUv;
uniform vec4 uRect; uniform vec2 uScale, uAnchor, uRes, uOff; uniform float uRz, uRy;
void main(){
  vUv = vec2(a.x*.5 + .5, .5 - a.y*.5);
  vec2 anchor = uRect.xy + uAnchor*uRect.zw;
  vec2 p = (uRect.xy + vUv*uRect.zw - anchor)*uScale;
  float cz = cos(uRz), sz = sin(uRz); p = vec2(p.x*cz - p.y*sz, p.x*sz + p.y*cz);
  // turn about the vertical axis with a 2400px perspective; w carries it so the texture stays true
  float z = -p.x*sin(uRy); p.x *= cos(uRy);
  float w = (2400. - z)/2400.;
  vec2 an = ((anchor + uOff)/uRes*2. - 1.)*vec2(1., -1.), pn = p/uRes*2.*vec2(1., -1.);
  gl_Position = vec4(an*w + pn, 0., w);
}`;

// uMode 0: a layer (blur = a smaller mip level read with nine soft taps; rounded corners)
// uMode 1: the field, blurred, masked to the edges, faded in, with grain over the base colour
// uMode 2: a plain fill, used for the dim between slides
const FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform int uMode;
uniform float uLod, uA, uClipX, uFade; uniform vec2 uTexel; uniform vec3 uBase;
uniform vec4 uColour, uUv, uRound, uMask, uRect;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
void main(){
  if (uMode == 2) { o = uColour; return; }
  if (uMode == 1) {
    vec2 uv = .5 + (vUv - .5)/1.12;
    vec3 c = textureLod(uTex, uv, 0.).rgb*.2;
    for (int i = 0; i < 8; i++){
      float k = float(i)*.785398; vec2 d = vec2(cos(k), sin(k))*uTexel;
      c += (textureLod(uTex, uv + d*2.4, 0.).rgb + textureLod(uTex, uv + d*5., 0.).rgb)*.05;
    }
    float y = vUv.y;
    float top = uMask.y > 0. ? 1. - clamp((y - uMask.x)/(uMask.y - uMask.x), 0., 1.) : 0.;
    float bot = uMask.z < 1. ? clamp((y - uMask.z)/(uMask.w - uMask.z), 0., 1.) : 0.;
    vec3 col = mix(uBase, c, max(top, bot)*uFade);
    col *= 1. + (hash(floor(gl_FragCoord.xy)) - .5)*.32;   // film grain, like an overlay blend
    o = vec4(col, 1.); return;
  }
  if (vUv.x > uClipX) discard;
  float r = exp2(uLod)*.6; vec2 uv = uUv.xy + vUv*uUv.zw;
  vec4 c = textureLod(uTex, uv, uLod)*.2;
  for (int i = 0; i < 8; i++){ float k = float(i)*.785398; c += textureLod(uTex, uv + vec2(cos(k), sin(k))*uTexel*r, uLod)*.1; }
  if (uRound != vec4(0.)) {
    vec2 h = uRect.zw*.5, q = vUv*uRect.zw - h;
    float rad = q.x < 0. ? (q.y < 0. ? uRound.x : uRound.w) : (q.y < 0. ? uRound.y : uRound.z);
    vec2 d = abs(q) - (h - rad);
    c *= clamp(.5 - (length(max(d, 0.)) - rad), 0., 1.);
  }
  o = c*uA;
}`;

const MASKS = { 'm-tb': [.14, .34, .66, .86], 'm-low': [0, 0, .52, .82], 'm-high': [.16, .46, 1, 1] };
const BASE = [32 / 255, 32 / 255, 32 / 255];

const clamp = v => Math.min(1, Math.max(0, v));
const smooth = v => (v = clamp(v), v * v * (3 - 2 * v));
const easeOut = p => 1 - (1 - clamp(p)) ** 4;           // close to cubic-bezier(.23, 1, .32, 1)

// Where the card pack and the card are at slide time tl (the personality slide).
const TURN_AT = 5.4;
function groupState(role, tl, flip) {
  const st = { alpha: 1, lod: 0, scale: [1, 1], off: [0, 0], rz: 0, ry: 0 };
  if (role === 'pack' || role === 'strip') {
    const e = easeOut((tl - .3) / 1.6);                     // the pack rises in
    st.alpha = e; st.off[1] = 80 * (1 - e); st.scale = [.94 + .06 * e, .94 + .06 * e]; st.lod = (1 - e) * 4;
    if (role === 'strip') {                                  // the strip lifts, then tears away
      const k = smooth((tl - 1.9) / 1.3);
      if (k < .3) { const f = k / .3; st.off[0] += 10 * f; st.off[1] -= 14 * f; st.rz = -2 * f * Math.PI / 180; }
      else { const f = (k - .3) / .7; st.off[0] += 10 + 250 * f; st.off[1] -= 14 + 506 * f; st.rz = -(2 + 12 * f) * Math.PI / 180; st.alpha *= 1 - f; }
    } else {                                                 // the open pack drops away
      const r = clamp((tl - 3) / 1.4);
      st.off[1] += 820 * smooth(r);
      st.alpha *= r < .75 ? 1 : 1 - (r - .75) / .25;
    }
    return st;
  }
  // the card waits behind the pack, then turns over half way through its life
  st.alpha = tl >= 1.9 ? 1 : 0;
  const turn = flip ? Math.PI * smooth((tl - TURN_AT) / 1.4) : 0;
  if (role === 'front') { st.ry = turn; if (turn >= Math.PI / 2) st.alpha = 0; }
  else if (role === 'back') { st.ry = turn - Math.PI; if (turn < Math.PI / 2) st.alpha = 0; }
  else st.ry = turn;                                         // the shadow turns with it
  return st;
}

// Where a layer is at slide time tl: how visible, blurred, scaled, moved and revealed.
function layerState(L, tl, t, secs, flip) {
  const a = L.anim;
  const out = { alpha: 1, lod: 0, scale: [1, 1], anchor: [.5, .5], clip: 1, off: [0, 0], rz: 0, ry: 0 };
  if (a.kind === 'chrome') { out.alpha = smooth(t / .5); return out; }
  const q = clamp((tl - (secs - .5)) / .4);                   // blur away before the cut
  if (a.kind === 'group') Object.assign(out, groupState(a.role, tl, flip));
  else if (a.kind === 'blurIn') {                              // a slow rise out of a soft blur
    const e = easeOut((tl - a.at) / 1.4), s = a.scale ?? 1;
    out.alpha = e; out.lod = (1 - e) * 4.5; out.off = [0, 24 * (1 - e)]; out.scale = [s, s];
    if (a.out !== undefined) out.alpha *= 1 - clamp((tl - a.out) / .8);
  } else if (a.kind === 'rise') {
    const e = easeOut((tl - a.at) / .9);
    out.scale = [1, e]; out.anchor = [.5, 1]; out.alpha = e > 0 ? 1 : 0;
  } else if (a.kind === 'reveal') {
    const e = easeOut((tl - a.at) / 1.2);
    out.clip = e; out.alpha = e > 0 ? 1 : 0;
  } else if (a.kind === 'fade') {
    out.alpha = clamp((tl - a.at) / .6);
  }
  out.alpha *= 1 - q; out.lod += q * q * 6;
  return out;
}

// A WebGL canvas of its own for bg.js, kept after each draw so the stage can read it.
function sideCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false });
  return { canvas: c, bg: window.BG.create(c) };
}

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false, premultipliedAlpha: true });
  if (!gl) throw new Error('no-webgl2');
  const field = sideCanvas(108, 192);
  const foils = { a: sideCanvas(280, 400), b: sideCanvas(280, 400) };

  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.bindAttribLocation(prog, 0, 'a'); gl.linkProgram(prog);
  const U = {};
  for (const n of ['uRect', 'uScale', 'uAnchor', 'uRes', 'uOff', 'uRz', 'uRy', 'uTex', 'uMode', 'uLod', 'uA', 'uClipX', 'uFade',
    'uTexel', 'uBase', 'uColour', 'uUv', 'uRound', 'uMask']) U[n] = gl.getUniformLocation(prog, n);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  // textures the side canvases are copied into each frame
  const blank = document.createElement('canvas'); blank.width = blank.height = 2;
  const sideTex = { field: null, a: null, b: null };
  for (const k of Object.keys(sideTex)) {
    const tex = gl.createTexture(); uploadCanvas(gl, tex, blank);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    sideTex[k] = tex;
  }

  let slides = [], chrome = [], starts = [], total = 0;

  const drawField = (s, tl) => field.bg.draw({ mode: s.mode, palette: s.palette, animate: true, loop: 3600, grain: 0, angle: 0,
    bloom: 0, fringe: 0, vig: 0, light: 0, grainSize: 1 }, tl / 3600 * Math.PI * 2);
  const drawFoil = (k, tl) => foils[k].bg.draw({ mode: 0, palette: FOILS[k].palette, seed: FOILS[k].seed, animate: true, amount: 1, anim: 0,
    scale: 1, warp: .9, soft: .9, grain: .35, detail: .5, grainSize: 1, bloom: 0, fringe: 0, vig: 0, light: 0, angle: 0 }, tl / 20 * Math.PI * 2);

  const api = {
    canvas,
    showLayers: true,
    get duration() { return total; },
    get count() { return slides.length; },
    start: i => starts[i],
    secs: i => slides[i].secs,
    still: i => starts[i] + slides[i].still,
    get lost() { return gl.isContextLost(); },
    slideAt: t => { let i = 0; while (i < starts.length - 1 && t >= starts[i + 1]) i++; return i; },

    // build every slide's layers, then wait until bg.js has compiled each look
    async load(specs, recap) {
      const fonts = [`800 40px "${FONT_WIDE}"`, `800 40px "${FONT_FIGURES}"`, `500 40px "${FONT_TEXT}"`, `700 40px "${FONT_TEXT}"`, `400 40px "${FONT_LOGO}"`];
      // a font that fails to load falls back to the system face rather than stopping the recap
      await Promise.race([Promise.allSettled(fonts.map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 3000))]);
      for (const L of [...chrome, ...slides.flatMap(s => s.layers)]) if (L.tex) gl.deleteTexture(L.tex);
      chrome = buildChrome(gl, recap);
      slides = specs.map(spec => buildSlide(gl, spec, recap));
      ({ starts, total } = timeline(specs));
      const begin = performance.now();
      const until = async fn => { while (!fn() && performance.now() - begin < 15000) await new Promise(r => requestAnimationFrame(r)); };
      for (const s of slides) await until(() => drawField(s, 3));
      await until(() => drawFoil('a', 3) & drawFoil('b', 3));
    },

    render(t) {
      const i = api.slideAt(t), s = slides[i], tl = t - starts[i];
      if (!drawField(s, tl)) return false;
      for (const k of s.foils) if (!drawFoil(k, tl)) return false;
      uploadCanvas(gl, sideTex.field, field.canvas);
      for (const k of s.foils) uploadCanvas(gl, sideTex[k], foils[k].canvas);
      for (const L of s.layers) if (L.count) L.update(Math.round(L.count.to * easeOut((tl - L.count.at) / L.count.dur)));

      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog); gl.bindVertexArray(vao);
      gl.uniform2f(U.uRes, W, H); gl.uniform1i(U.uTex, 0); gl.activeTexture(gl.TEXTURE0);
      place([0, 0, W, H], { scale: [1, 1], anchor: [.5, .5], off: [0, 0], rz: 0, ry: 0 });

      // the field, fading in slowly at the start of each slide
      gl.disable(gl.BLEND);
      gl.uniform1i(U.uMode, 1); gl.bindTexture(gl.TEXTURE_2D, sideTex.field);
      gl.uniform2f(U.uTexel, 1 / 108, 1 / 192); gl.uniform3f(U.uBase, ...BASE);
      gl.uniform4f(U.uMask, ...MASKS[s.mask]); gl.uniform1f(U.uFade, smooth(tl / 2.4));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // dim in and out between slides
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const dim = 1 - Math.min(smooth(tl / .35), 1 - smooth((tl - (s.secs - .3)) / .3));
      if (dim > .001) { gl.uniform1i(U.uMode, 2); gl.uniform4f(U.uColour, 0, 0, 0, dim); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }

      gl.uniform1i(U.uMode, 0);
      if (api.showLayers) {
        for (const L of chrome) sprite(L, layerState(L, tl, t, s.secs, s.flip));
        for (const L of s.layers) sprite(L, layerState(L, tl, t, s.secs, s.flip));
      }
      gl.disable(gl.BLEND); gl.bindVertexArray(null);
      return true;
    },

    debugLayerState(t) {
      const i = api.slideAt(t), tl = t - starts[i], s = slides[i];
      return [...chrome, ...s.layers].map(L => {
        const st = layerState(L, tl, t, s.secs, s.flip);
        return { text: L.text, chrome: !!L.chrome, at: L.anim.at ?? 0, alpha: st.alpha, lod: st.lod, ry: st.ry, role: L.anim.role, value: L.value, drawW: L.drawW, maxW: L.maxW, rect: L.rect };
      });
    },
  };

  function place(rect, st) {
    gl.uniform4f(U.uRect, ...rect); gl.uniform2f(U.uScale, ...st.scale); gl.uniform2f(U.uAnchor, ...st.anchor);
    gl.uniform2f(U.uOff, ...st.off); gl.uniform1f(U.uRz, st.rz); gl.uniform1f(U.uRy, st.ry);
  }

  function sprite(L, st) {
    if (st.alpha <= .002) return;
    gl.bindTexture(gl.TEXTURE_2D, L.src ? sideTex[L.src] : L.tex);
    place(L.rect, st);
    gl.uniform1f(U.uLod, st.lod); gl.uniform1f(U.uA, st.alpha); gl.uniform1f(U.uClipX, st.clip);
    gl.uniform2f(U.uTexel, 1 / L.texW, 1 / L.texH);
    gl.uniform4f(U.uUv, ...(L.uv || [0, 0, 1, 1])); gl.uniform4f(U.uRound, ...(L.round || [0, 0, 0, 0]));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  return api;
}
