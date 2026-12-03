// Saving: the whole recap as an MP4 with music, or one PNG per slide. Everything happens on the device.
import { SLIDE_SECONDS } from './slides.js';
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

  for (let f = 0; f < total; f++) {
    if (f % 10 === 0) {
      onProgress(f, total);
      await new Promise(r => setTimeout(r, 0));
      await whenVisible();
    }
    renderer.render(f / FPS);
    await video.add(f / FPS, 1 / FPS);   // the canvas is captured before this first awaits
  }
  video.close();
  await output.finalize();
  onProgress(total, total);
  return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), seconds, hasAudio };
}

// One PNG per slide, taken once its text has settled.
export async function exportPngs(renderer) {
  const blobs = [], n = Math.round(renderer.duration / SLIDE_SECONDS);
  for (let i = 0; i < n; i++) {
    renderer.render(i * SLIDE_SECONDS + 3.4);
    blobs.push(await new Promise(r => renderer.canvas.toBlob(r, 'image/png')));
  }
  return blobs;
}
