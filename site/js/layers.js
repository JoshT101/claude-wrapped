// Layers are pictures drawn once with canvas 2D (text, bars, grids), uploaded to the GPU as
// mipmapped textures, then blurred and moved by the renderer every frame. Positions are in
// the 1080×1920 story frame.
import { FONT_SANS } from './config.js';

export const W = 1080, H = 1920;
const DEFAULT_MAX_W = 960;

const fontFor = (o, size) =>
  `${o.italic ? 'italic ' : ''}${o.weight} ${size}px "${o.family || FONT_SANS}", system-ui, sans-serif`;

// A block of text lines. Text wider than maxW shrinks until it fits, so nothing ever clips.
// opts: { lines, size, weight, family?, italic?, fill, alpha?, stroke?, strokeW?, glow?, align?, x?, y, maxW?, lh?, track?, anim }
export function textLayer(gl, o) {
  const maxW = o.maxW || DEFAULT_MAX_W, align = o.align || 'center';
  const measure = document.createElement('canvas').getContext('2d');
  const widest = size => {
    measure.font = fontFor(o, size);
    if (o.track) measure.letterSpacing = o.track + 'px';
    return Math.max(...o.lines.map(l => measure.measureText(l).width));
  };
  let size = o.size, w = widest(size);
  while (w > maxW && size > 8) { size = Math.floor(size * maxW / w * 1000) / 1000 - 0.5; w = widest(size); }

  const lh = size * (o.lh || 1.15), pad = Math.ceil(size * .3) + (o.glow ? 80 : 24);
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = Math.ceil(w + pad * 2); c.height = Math.ceil(lh * o.lines.length + pad * 2);
  x.font = fontFor(o, size); x.textAlign = align; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.direction = 'inherit';
  if (o.track) x.letterSpacing = o.track + 'px';
  const lx = align === 'left' ? pad : align === 'right' ? c.width - pad : c.width / 2;
  o.lines.forEach((line, k) => {
    const ly = pad + lh * (k + .5);
    if (o.glow) {                                  // soft neon outline: wide cyan haze, tight coral glow
      x.lineWidth = o.strokeW || 5; x.strokeStyle = o.stroke;
      x.shadowColor = 'rgba(97,215,240,.5)'; x.shadowBlur = 70; x.strokeText(line, lx, ly);
      x.shadowColor = 'rgba(240,138,122,.9)'; x.shadowBlur = 26; x.strokeText(line, lx, ly); x.shadowBlur = 0;
    }
    x.globalAlpha = o.alpha ?? 1; x.fillStyle = o.fill; x.fillText(line, lx, ly); x.globalAlpha = 1;
    if (o.stroke) { x.lineWidth = o.strokeW || 5; x.strokeStyle = o.stroke; x.strokeText(line, lx, ly); }
  });

  const ax = o.x ?? W / 2;
  const left = align === 'left' ? ax - pad : align === 'right' ? ax - c.width + pad : ax - c.width / 2;
  const layer = canvasLayer(gl, c, [left, o.y - c.height / 2, c.width, c.height], o.anim);
  return Object.assign(layer, { text: o.lines.join(' '), drawW: w, maxW });
}

// Any 2D canvas as a layer at rect [x, y, w, h].
export function canvasLayer(gl, canvas2d, rect, anim) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas2d);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { tex, rect, anim, texW: canvas2d.width, texH: canvas2d.height, text: '', drawW: 0, maxW: Infinity };
}

// Split text into at most maxLines lines of whole words that fit maxW at this font (the last line
// keeps whatever is left; textLayer then shrinks it if it is still too wide).
export function wrapLines(text, { size, weight, family, italic }, maxW, maxLines = 2) {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = fontFor({ weight, family, italic }, size);
  const words = text.split(' '), lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > maxW && lines.length < maxLines - 1) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
