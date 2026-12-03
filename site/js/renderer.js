// One frame at time t, drawn the same way for live playback and for export.
// bg.js draws the heat-map field on the stage's own WebGL2 context, then this file dims it
// between slides and draws the layers (text, bars, grids) on top with a GPU blur.
import { SLIDE_SECONDS } from './slides.js';
import { buildSlide, buildChrome } from './slide-art.js';
import { FONT_SANS, FONT_COND } from './config.js';
import { W, H } from './layers.js';

const VS = `#version 300 es
in vec2 a; out vec2 vUv;
uniform vec4 uRect; uniform vec2 uScale, uAnchor, uRes;
void main(){
  vUv = vec2(a.x*.5 + .5, .5 - a.y*.5);
  vec2 anchor = uRect.xy + uAnchor*uRect.zw;
  vec2 px = anchor + (uRect.xy + vUv*uRect.zw - anchor)*uScale;
  vec2 c = px/uRes*2. - 1.; gl_Position = vec4(c.x, -c.y, 0., 1.);
}`;
// blur = read a smaller mip level with nine soft taps; cheap, and works in every WebGL2 browser including Safari
const FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform float uLod, uA, uClipX; uniform vec2 uTexel; uniform vec4 uColour;
void main(){
  if (uColour.a > 0.) { o = uColour; return; }          // plain fill, used for the dim between slides
  if (vUv.x > uClipX) discard;
  float r = exp2(uLod)*.6; vec4 c = textureLod(uTex, vUv, uLod)*.2;
  for (int i = 0; i < 8; i++){ float k = float(i)*.785398; c += textureLod(uTex, vUv + vec2(cos(k), sin(k))*uTexel*r, uLod)*.1; }
  o = c*uA;
}`;

const clamp = v => Math.min(1, Math.max(0, v));
const smooth = v => (v = clamp(v), v * v * (3 - 2 * v));
const easeOut = p => 1 - (1 - p) ** 3;

// Where a layer is at slide-local time tl: how visible, how blurred, how scaled, how revealed.
function layerState(L, tl, t) {
  const a = L.anim;
  if (a.kind === 'chrome') return { alpha: smooth(t / .5), lod: 0, scale: [1, 1], anchor: [.5, .5], clip: 1 };
  const q = clamp((tl - (SLIDE_SECONDS - .5)) / .4);               // blur away before the cut
  const out = { alpha: 1 - q, lod: q * q * 6, scale: [1, 1], anchor: [.5, .5], clip: 1 };
  if (a.kind === 'blurIn') {
    const p = clamp((tl - a.at) / .55), e = easeOut(p);              // sharpen out of a heavy blur
    out.alpha *= Math.min(1, p * 2.2); out.lod += (1 - e) * 5.2; out.scale = [1.05 - .05 * e, 1.05 - .05 * e];
  } else if (a.kind === 'rise') {
    const e = easeOut(clamp((tl - a.at) / .7));
    out.scale = [1, e]; out.anchor = [.5, 1]; out.alpha *= e > 0 ? 1 : 0;
  } else if (a.kind === 'reveal') {
    const e = easeOut(clamp((tl - a.at) / .9));
    out.clip = e; out.alpha *= e > 0 ? 1 : 0;
  } else if (a.kind === 'fade') {
    out.alpha *= clamp((tl - a.at) / .4);
  }
  return out;
}

export function createRenderer(canvas) {
  // ask for the context first so our settings win; bg.js then gets the same context
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false, premultipliedAlpha: true });
  const bg = window.BG.create(canvas);

  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.bindAttribLocation(prog, 0, 'a'); gl.linkProgram(prog);
  const U = {};
  for (const n of ['uRect', 'uScale', 'uAnchor', 'uRes', 'uTex', 'uLod', 'uA', 'uClipX', 'uTexel', 'uColour']) U[n] = gl.getUniformLocation(prog, n);

  // our own vertex array: a full quad. It holds the same corners as bg.js's quad, so either buffer
  // being bound when bg.js sets its attribute pointer draws the same thing.
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  let slides = [], chrome = [];
  const settings = (s, tl) => ({ mode: s.mode, palette: s.palette, animate: true, loop: 3600, grain: .35, angle: 0, bloom: 0, fringe: 0, vig: 0, light: 0, grainSize: 1, _phase: tl / 3600 * Math.PI * 2 });

  const api = {
    canvas,
    showLayers: true,
    get duration() { return slides.length * SLIDE_SECONDS; },
    slideAt: t => Math.min(slides.length - 1, Math.max(0, Math.floor(t / SLIDE_SECONDS))),

    // build every slide's layers, then wait until bg.js has compiled each look
    async load(specs, recap) {
      const fonts = [`700 40px "${FONT_SANS}"`, `900 40px "${FONT_SANS}"`, `italic 700 40px "${FONT_COND}"`];
      await Promise.race([Promise.all(fonts.map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 3000))]);
      for (const L of [...chrome, ...slides.flatMap(s => s.layers)]) gl.deleteTexture(L.tex);
      chrome = buildChrome(gl, recap);
      slides = specs.map(spec => buildSlide(gl, spec, recap));
      const start = performance.now();
      for (const s of slides) {
        while (!api.drawBackground(s, 3) && performance.now() - start < 15000) await new Promise(r => requestAnimationFrame(r));
      }
    },

    drawBackground(s, tl) {
      gl.bindVertexArray(null); gl.disable(gl.BLEND);
      const st = settings(s, tl);
      return bg.draw(st, st._phase);
    },

    render(t) {
      const i = api.slideAt(t), s = slides[i], tl = t - i * SLIDE_SECONDS;
      if (!api.drawBackground(s, tl)) return false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog); gl.bindVertexArray(vao);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(U.uRes, W, H); gl.uniform1i(U.uTex, 0); gl.activeTexture(gl.TEXTURE0);
      // dim in and out between slides (a black fill drawn over the whole frame)
      const dim = 1 - Math.min(smooth(tl / .35), 1 - smooth((tl - (SLIDE_SECONDS - .3)) / .3));
      if (dim > .001) {
        gl.uniform4f(U.uColour, 0, 0, 0, dim); gl.uniform4f(U.uRect, 0, 0, W, H);
        gl.uniform2f(U.uScale, 1, 1); gl.uniform2f(U.uAnchor, .5, .5);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.uniform4f(U.uColour, 0, 0, 0, 0);
      if (api.showLayers) for (const L of [...chrome, ...s.layers]) sprite(L, layerState(L, tl, t));
      gl.disable(gl.BLEND); gl.bindVertexArray(null);
      return true;
    },

    debugLayerState(t) {
      const i = api.slideAt(t), tl = t - i * SLIDE_SECONDS;
      return [...chrome, ...slides[i].layers].map(L => {
        const st = layerState(L, tl, t);
        return { text: L.text, chrome: !!L.chrome, at: L.anim.at ?? 0, alpha: st.alpha, lod: st.lod, drawW: L.drawW, maxW: L.maxW, rect: L.rect };
      });
    },
  };

  function sprite(L, st) {
    if (st.alpha <= .002) return;
    gl.bindTexture(gl.TEXTURE_2D, L.tex);
    gl.uniform4f(U.uRect, ...L.rect); gl.uniform2f(U.uScale, ...st.scale); gl.uniform2f(U.uAnchor, ...st.anchor);
    gl.uniform1f(U.uLod, st.lod); gl.uniform1f(U.uA, st.alpha); gl.uniform1f(U.uClipX, st.clip);
    gl.uniform2f(U.uTexel, 1 / L.texW, 1 / L.texH);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  return api;
}
