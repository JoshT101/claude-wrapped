// Layers are pictures drawn once with canvas 2D (text, bars, grids, card faces), uploaded to the GPU
// as mipmapped textures, then blurred and moved by the renderer every frame. Positions are in
// the 1080×1920 story frame.
import { FONT_TEXT } from './config.js';

export const W = 1080, H = 1920;

// Safari 15 has WebGL 2 but no canvas roundRect. Same shapes, drawn with arcs.
// r is one radius, or [top-left, top-right, bottom-right, bottom-left] as the slides use it.
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r = 0) {
    const [tl, tr = tl, br = tl, bl = tr] = [].concat(r);
    this.moveTo(x + tl, y);
    this.arcTo(x + w, y, x + w, y + h, tr); this.arcTo(x + w, y + h, x, y + h, br);
    this.arcTo(x, y + h, x, y, bl); this.arcTo(x, y, x + w, y, tl);
    this.closePath();
  };
}
const DEFAULT_MAX_W = 960;

export const fontFor = (o, size) => `${o.weight} ${size}px "${o.family || FONT_TEXT}", system-ui, sans-serif`;

// The size at which the widest line fits maxW (never larger than the size asked for).
export function fitSize(o, maxW) {
  const measure = document.createElement('canvas').getContext('2d');
  const widest = size => {
    measure.font = fontFor(o, size);
    measure.letterSpacing = (o.track || 0) + 'px';
    return Math.max(...o.lines.map(l => measure.measureText(l).width));
  };
  let size = o.size, w = widest(size);
  while (w > maxW && size > 8) { size = Math.max(8, Math.floor(size * maxW / w * 1000) / 1000 - 0.5); w = widest(size); }
  return { size, w };
}

// Draws lines of text into a 2D context from `top`; returns the height used.
export function drawLines(x, o, size, lx, top) {
  const lh = size * (o.lh || 1.15);
  x.font = fontFor(o, size); x.textAlign = o.align || 'center'; x.textBaseline = 'middle';
  x.letterSpacing = (o.track || 0) + 'px';
  x.globalAlpha = o.alpha ?? 1; x.fillStyle = o.fill;
  o.lines.forEach((line, k) => x.fillText(line, lx, top + lh * (k + .5)));
  x.globalAlpha = 1;
  return lh * o.lines.length;
}

// A block of text lines. Text wider than maxW shrinks until it fits, so nothing ever clips.
// opts: { lines, size, weight, family?, fill, alpha?, align?, x?, y, maxW?, lh?, track?, anim }
export function textLayer(gl, o) {
  const maxW = o.maxW || DEFAULT_MAX_W, align = o.align || 'center';
  const { size, w } = fitSize(o, maxW);
  const lh = size * (o.lh || 1.15), pad = Math.ceil(size * .3) + 24;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = Math.ceil(w + pad * 2); c.height = Math.ceil(lh * o.lines.length + pad * 2);
  const lx = align === 'left' ? pad : align === 'right' ? c.width - pad : c.width / 2;
  drawLines(x, o, size, lx, pad);

  const ax = o.x ?? W / 2;
  const left = align === 'left' ? ax - pad : align === 'right' ? ax - c.width + pad : ax - c.width / 2;
  const layer = canvasLayer(gl, c, [left, o.y - c.height / 2, c.width, c.height], o.anim);
  return Object.assign(layer, { text: o.lines.join(' '), drawW: w, maxW });
}

// A number that counts up from 0. Sized once from its final value and drawn in tabular figures
// (FONT_FIGURES), so it doesn't wobble as it changes. update(v) redraws it.
// opts: textLayer's, plus { to, fmt, count: { at, dur } }
export function countLayer(gl, o) {
  const final = o.fmt(o.to), maxW = o.maxW || DEFAULT_MAX_W;
  const { size, w } = fitSize({ ...o, lines: [final] }, maxW);
  const lh = size * (o.lh || 1.15), pad = Math.ceil(size * .3) + 24;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = Math.ceil(w + pad * 2); c.height = Math.ceil(lh + pad * 2);
  let shown = null;
  const draw = v => {
    const s = o.fmt(v);
    if (s === shown) return false;
    shown = s;
    x.clearRect(0, 0, c.width, c.height);
    drawLines(x, { ...o, lines: [s] }, size, c.width / 2, pad);
    return true;
  };
  draw(o.to);
  const layer = canvasLayer(gl, c, [W / 2 - c.width / 2, o.y - c.height / 2, c.width, c.height], o.anim);
  layer.count = { ...o.count, to: o.to };
  layer.update = v => { layer.value = v; if (draw(v)) uploadCanvas(gl, layer.tex, c); };
  return Object.assign(layer, { text: final, drawW: w, maxW });
}

export function uploadCanvas(gl, tex, canvas2d) {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas2d);
  gl.generateMipmap(gl.TEXTURE_2D);
}

// Any 2D (or WebGL) canvas as a layer at rect [x, y, w, h].
export function canvasLayer(gl, canvas2d, rect, anim) {
  const tex = gl.createTexture();
  uploadCanvas(gl, tex, canvas2d);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { tex, rect, anim, texW: canvas2d.width, texH: canvas2d.height, text: '', drawW: 0, maxW: Infinity };
}

// Split text into at most maxLines lines of whole words that fit maxW at this font (the last line
// keeps whatever is left; textLayer then shrinks it if it is still too wide). Lines are balanced like
// CSS text-wrap: balance, so a short last word never sits on its own.
export function wrapLines(text, { size, weight, family }, maxW, maxLines = 2) {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = fontFor({ weight, family }, size);
  const words = text.split(' ');
  const greedy = w => {
    const lines = [];
    let line = '';
    for (const word of words) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > w && lines.length < maxLines - 1) { lines.push(line); line = word; }
      else line = next;
    }
    if (line) lines.push(line);
    return lines;
  };
  const fits = (lines, w) => lines.every(l => ctx.measureText(l).width <= w);
  const lines = greedy(maxW);
  if (lines.length < 2 || !fits(lines, maxW)) return lines;
  // the narrowest width that still gives the same number of lines
  let lo = 0, hi = maxW;
  for (let k = 0; k < 14; k++) {
    const mid = (lo + hi) / 2, got = greedy(mid);
    if (got.length === lines.length && fits(got, mid)) hi = mid; else lo = mid;
  }
  return greedy(hi);
}
