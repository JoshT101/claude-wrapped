// The landing's backdrop: the same bg.js heat field the slides use, drawn once (no per-frame cost),
// copied into a plain 2D canvas, and its WebGL context let go. CSS scales and softens it.
import { modeFor } from './slide-art.js';

export async function paintGlow(target, look = 'Heat field', pack = 'Violet', phase = 1.5) {
  try {
    const wide = innerWidth > innerHeight;
    const w = wide ? 192 : 108, h = wide ? 108 : 192;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const gl = c.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false });
    if (!gl) return;
    const palette = window.BG_PACKS.find(p => p.id === 'heatmap').palettes[pack];
    const bg = window.BG.create(c);
    const opts = { mode: modeFor(look), palette, animate: true, loop: 3600, grain: 0, angle: 0,
      bloom: 0, fringe: 0, vig: 0, light: 0, grainSize: 1 };
    // bg.js compiles its shaders in the background and returns false until it has drawn
    const begin = performance.now();
    while (!bg.draw(opts, phase)) {
      if (performance.now() - begin > 10000) return;
      await new Promise(r => requestAnimationFrame(r));
    }
    target.width = w; target.height = h;
    target.getContext('2d').drawImage(c, 0, 0);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    target.classList.add('on');
  } catch { /* no glow is fine: the page is still dark and readable */ }
}
