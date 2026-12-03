// The story player: taps, holds, the progress bar and the music, all following one clock.
const HOLD_MS = 250;        // a press this long pauses instead of skipping
const SETTLE = .8;          // playback stops this long before the end, on the share card's settled frame

export function createPlayer(renderer, { canvas, progressEl, music, onEnd }) {
  const audio = music?.element ?? null;
  const end = () => Math.max(0, renderer.duration - SETTLE);
  let t = 0, playing = false, startedAt = 0, startT = 0, raf = 0, held = false, pressAt = 0, lastSync = 0, fading = 0;

  // one segment per slide, filled as the clock passes it
  progressEl.replaceChildren();
  const fills = Array.from({ length: renderer.count }, () => {
    const seg = document.createElement('span'), fill = document.createElement('i');
    seg.append(fill); progressEl.append(seg); return fill;
  });

  const now = () => (playing && !held ? startT + (performance.now() - startedAt) / 1000 : t);
  const musicAt = time => (audio && audio.duration ? time % audio.duration : time);

  function frame() {
    raf = requestAnimationFrame(frame);
    t = Math.min(now(), end());
    if (playing && t >= end()) stopAtEnd();
    renderer.render(t);
    // transform, not width: no layout per frame
    fills.forEach((f, i) => { f.style.transform = `scaleX(${Math.min(1, Math.max(0, (t - renderer.start(i)) / renderer.secs(i)))})`; });
    // the clock leads; pull the music back if it drifts
    if (audio && playing && !held && performance.now() - lastSync > 1000) {
      lastSync = performance.now();
      if (Math.abs(audio.currentTime - musicAt(t)) > .08) audio.currentTime = musicAt(t);
    }
  }

  function stopAtEnd() {
    playing = false; t = end();
    if (audio && !audio.paused) fadeOut();
    onEnd?.();
  }

  function fadeOut() {
    const from = audio.volume, start = performance.now();
    cancelAnimationFrame(fading);
    const step = () => {
      const k = Math.min(1, (performance.now() - start) / 1500);
      audio.volume = from * (1 - k);
      if (k < 1) fading = requestAnimationFrame(step); else { audio.pause(); audio.volume = from; }
    };
    fading = requestAnimationFrame(step);
  }

  const api = {
    get t() { return t; },
    get playing() { return playing; },
    audio,
    get muted() { return audio ? audio.muted : true; },
    set muted(v) { if (audio) audio.muted = v; },
    play() {
      if (t >= end()) t = 0;
      playing = true; startT = t; startedAt = performance.now();
      if (audio) { cancelAnimationFrame(fading); audio.currentTime = musicAt(t); audio.play().catch(() => {}); }
    },
    pause() { t = now(); playing = false; audio?.pause(); },
    seek(to) {
      t = Math.min(Math.max(0, to), end()); startT = t; startedAt = performance.now();
      if (audio) audio.currentTime = musicAt(t);
    },
    next() { const i = renderer.slideAt(t) + 1; api.seek(i < renderer.count ? renderer.start(i) : renderer.duration); },
    prev() { api.seek(renderer.start(Math.max(0, renderer.slideAt(t) - 1))); },
    destroy() {
      cancelAnimationFrame(raf); cancelAnimationFrame(fading); audio?.pause();
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
    },
  };

  // tap right two thirds = next, left third = back, hold = pause until release
  let holdTimer = 0;
  function down(e) {
    pressAt = performance.now();
    holdTimer = setTimeout(() => { if (playing) { t = now(); held = true; audio?.pause(); } }, HOLD_MS);
    canvas.setPointerCapture?.(e.pointerId);
  }
  function up(e) {
    clearTimeout(holdTimer);
    if (held) {
      held = false; startT = t; startedAt = performance.now();
      if (audio && playing) audio.play().catch(() => {});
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
