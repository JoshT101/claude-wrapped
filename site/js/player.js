// The story player: taps, holds, the progress bar and the music, all following one clock.
import { liveMusic } from './audio.js';
const HOLD_MS = 250;        // a press this long pauses instead of skipping
const SETTLE = .8;          // playback stops this long before the end, on the share card's settled frame

export function createPlayer(renderer, { canvas, progressEl, music, onEnd }) {
  const audio = music ? liveMusic(music.buffer) : null;
  const end = () => Math.max(0, renderer.duration - SETTLE);
  let t = 0, playing = false, startedAt = 0, startT = 0, raf = 0, held = false, pressAt = 0, lastSync = 0;

  // one segment per slide, filled as the clock passes it
  progressEl.replaceChildren();
  const fills = Array.from({ length: renderer.count }, () => {
    const seg = document.createElement('span'), fill = document.createElement('i');
    seg.append(fill); progressEl.append(seg); return fill;
  });

  const now = () => (playing && !held ? startT + (performance.now() - startedAt) / 1000 : t);

  function frame() {
    raf = requestAnimationFrame(frame);
    t = Math.min(now(), end());
    if (playing && t >= end()) stopAtEnd();
    renderer.render(t);
    // transform, not width: no layout per frame
    fills.forEach((f, i) => { f.style.transform = `scaleX(${Math.min(1, Math.max(0, (t - renderer.start(i)) / renderer.secs(i)))})`; });
    // once a second, check the music still matches the slides (iOS stops sound in the background
    // while the clock runs on). Restarting a Web Audio source is clean, so a big gap just restarts it.
    if (audio?.playing && playing && !held && performance.now() - lastSync > 1000) {
      lastSync = performance.now();
      const d = Math.abs(audio.time - t % audio.duration);
      if (Math.min(d, audio.duration - d) > .25) audio.play(t);
    }
  }

  function stopAtEnd() {
    playing = false; t = end();
    audio?.fadeOut(1.5);
    onEnd?.();
  }

  const api = {
    get t() { return t; },
    get playing() { return playing; },
    music: audio,
    get muted() { return audio ? audio.muted : true; },
    set muted(v) { if (audio) audio.muted = v; },
    play() {
      if (t >= end()) t = 0;
      playing = true; startT = t; startedAt = performance.now();
      audio?.play(t);
    },
    pause() { t = now(); playing = false; audio?.stop(); },
    seek(to) {
      t = Math.min(Math.max(0, to), end()); startT = t; startedAt = performance.now();
      if (audio && playing && !held) audio.play(t);
    },
    next() { const i = renderer.slideAt(t) + 1; api.seek(i < renderer.count ? renderer.start(i) : renderer.duration); },
    prev() { api.seek(renderer.start(Math.max(0, renderer.slideAt(t) - 1))); },
    destroy() {
      cancelAnimationFrame(raf); audio?.close();
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
    },
  };

  // tap right two thirds = next, left third = back, hold = pause until release
  let holdTimer = 0;
  function down(e) {
    if (!e.isPrimary) return;   // a second finger is a pinch the browser handles, not a tap or a hold
    clearTimeout(holdTimer);
    pressAt = performance.now();
    holdTimer = setTimeout(() => { if (playing) { t = now(); held = true; audio?.stop(); } }, HOLD_MS);
    canvas.setPointerCapture?.(e.pointerId);
  }
  function up(e) {
    if (!e.isPrimary) return;
    clearTimeout(holdTimer);
    if (held) {
      held = false; startT = t; startedAt = performance.now();
      if (playing) audio?.play(t);
      return;
    }
    if (e.type === 'pointercancel' || performance.now() - pressAt >= HOLD_MS) return;
    const r = canvas.getBoundingClientRect();
    if (e.clientX - r.left < r.width / 3) api.prev(); else api.next();
  }
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);

  frame();
  return api;
}
