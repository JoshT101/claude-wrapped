// Saving: the whole recap as an MP4 with music, or one PNG per slide. Everything happens on the device.
import { mixdown } from './audio.js';

const FPS = 30;
let mb = null;   // Mediabunny, loaded on the first export only
const mediabunny = async () => (mb ??= await import('../vendor/mediabunny.min.mjs'));

// Resolves once the page is visible again, so a locked phone pauses the export instead of dropping frames.
const whenVisible = () => new Promise(resolve => {
  if (!document.hidden) return resolve();
  const on = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', on); resolve(); } };
  document.addEventListener('visibilitychange', on);
});

export async function exportVideo(renderer, music, onProgress = () => {}) {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource,
    getFirstEncodableVideoCodec, getFirstEncodableAudioCodec } = await mediabunny();
  const canvas = renderer.canvas, seconds = renderer.duration, total = Math.round(seconds * FPS);

  const codec = await getFirstEncodableVideoCodec(['avc'], { width: canvas.width, height: canvas.height, bitrate: 6_000_000 });
  if (codec !== 'avc') throw new Error('no-h264');
  const hasAudio = !!music && (await getFirstEncodableAudioCodec(['aac'])) === 'aac';

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate: 6_000_000 });
  output.addVideoTrack(video, { frameRate: FPS });
  const audio = hasAudio ? new AudioBufferSource({ codec: 'aac', bitrate: 128_000 }) : null;
  if (audio) output.addAudioTrack(audio);
  await output.start();

  if (audio) { await audio.add(await mixdown(music, seconds)); audio.close(); }

  // Keyframes go only where a slide changes. Each one sharpens the grain a touch, which flickers on a
  // held slide but disappears inside a slide change's blur.
  const keyFrames = new Set(Array.from({ length: renderer.count }, (_, i) => Math.round(renderer.start(i) * FPS)));
  for (let f = 0; f < total; f++) {
    if (f % 10 === 0) {
      onProgress(f, total);
      await new Promise(r => setTimeout(r, 0));
      await whenVisible();
    }
    renderer.render(f / FPS);
    await video.add(f / FPS, 1 / FPS, { keyFrame: keyFrames.has(f) });   // the canvas is captured before this first awaits
  }
  video.close();
  await output.finalize();
  onProgress(total, total);
  return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), seconds, hasAudio };
}

// One PNG per slide, taken once it has settled (after the count-up, and with the card turned over).
export async function exportPngs(renderer) {
  const blobs = [];
  for (let i = 0; i < renderer.count; i++) {
    renderer.render(renderer.still(i));
    blobs.push(await new Promise(r => renderer.canvas.toBlob(r, 'image/png')));
  }
  return blobs;
}
