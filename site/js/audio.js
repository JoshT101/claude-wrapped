// Music: one track, played live under the slides and mixed into the saved video.

// Fetch and decode the track once. Returns null if anything fails, so the recap still plays, silently.
export async function loadMusic(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bytes = await res.arrayBuffer();
    const buffer = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes.slice(0));
    const element = new Audio(URL.createObjectURL(new Blob([bytes], { type: 'audio/mp4' })));
    element.loop = true;
    element.preload = 'auto';
    return { element, buffer };
  } catch {
    return null;
  }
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
