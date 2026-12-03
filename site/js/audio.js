// Music: one track, played live under the slides and mixed into the saved video.

// Fetch and decode the track once. Returns null if anything fails, so the recap still plays, silently.
export async function loadMusic(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buffer = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await res.arrayBuffer());
    return { buffer };
  } catch {
    return null;
  }
}

// Live playback goes through Web Audio, not an <audio> element. iOS only lets sound start inside a tap,
// and seeking an element on iOS leaves a gap each time. A context unlocked by any tap stays unlocked,
// and every play or seek starts a fresh source at the right spot, so nothing is ever seeked.
let ctx = null;
const context = () => (ctx ??= new (window.AudioContext || window.webkitAudioContext)());

// Call from inside a tap or key press.
export function unlockAudio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}   // play with the iPhone on silent
  try { const c = context(); if (c.state !== 'running') c.resume().catch(() => {}); } catch {}
}

// The track, looped, starting from any second. time reads back where it is.
export function liveMusic(buffer) {
  const c = context();
  const out = c.createGain(), fade = c.createGain();
  fade.connect(out).connect(c.destination);
  let src = null, from = 0, startedAt = 0, muted = false;
  const stopSource = () => { try { src?.stop(); } catch {} src?.disconnect(); src = null; };
  return {
    play(at) {
      stopSource();
      if (c.state !== 'running') c.resume().catch(() => {});
      from = at % buffer.duration; startedAt = c.currentTime;
      src = c.createBufferSource(); src.buffer = buffer; src.loop = true; src.connect(fade);
      fade.gain.cancelScheduledValues(startedAt);
      fade.gain.setValueAtTime(0, startedAt); fade.gain.linearRampToValueAtTime(1, startedAt + .02);   // no click
      src.start(startedAt, from);
    },
    stop: stopSource,
    close() { stopSource(); out.disconnect(); },
    fadeOut(secs) {
      if (!src) return;
      const now = c.currentTime, ending = src;
      fade.gain.cancelScheduledValues(now); fade.gain.setValueAtTime(fade.gain.value, now);
      fade.gain.linearRampToValueAtTime(0, now + secs);
      ending.stop(now + secs);
    },
    get playing() { return !!src; },
    duration: buffer.duration,
    get time() { return src ? (from + c.currentTime - startedAt) % buffer.duration : null; },
    get muted() { return muted; },
    set muted(v) { muted = v; out.gain.setTargetAtTime(v ? 0 : 1, c.currentTime, .02); },
  };
}

// The music for a video of `seconds`: looped if the track is shorter, cut to length,
// with the last `fade` seconds faded out. 48 kHz stereo, ready for the encoder.
export async function mixdown(buffer, seconds, fade = 1.5) {
  const rate = 48000, ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const src = ctx.createBufferSource();
  src.buffer = buffer; src.loop = true;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(1, Math.max(0, seconds - fade));
  gain.gain.linearRampToValueAtTime(0, seconds);
  src.connect(gain).connect(ctx.destination);
  src.start(0);
  return ctx.startRendering();
}
