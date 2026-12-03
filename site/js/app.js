// App entry: five screens (landing, paste, review, player, save) around one renderer and one canvas.
import { parseReply } from './parse.js';
import { planSlides, slideTitle } from './slides.js';
import { createRenderer } from './renderer.js';
import { createPlayer } from './player.js';
import { loadMusic, unlockAudio } from './audio.js';
import { exportVideo, exportPngs } from './export.js';
import { saveFiles, inAppBrowser } from './save.js';
import { PROMPT } from './prompt.js';
import { MUSIC_URL, YEAR } from './config.js';
import { fmtBig, fmtDuration, fmtHour, fmtUSD, plural } from './derive.js';
import { $, el, rollLabel, fillArrows } from './ui.js';
import { paintGlow } from './glow.js';

const SCREENS = ['landing', 'paste', 'review', 'player', 'save'];
const story = $('story'), stage = $('stage');
// null when the browser has no WebGL 2; the page then says so instead of failing silently
let renderer = (() => { try { return createRenderer(stage); } catch { return null; } })();
let lastLoad = null;        // what the renderer last drew, so it can be rebuilt if the GPU drops it
const loadSlides = (specs, r) => { lastLoad = [specs, r]; return renderer.load(specs, r); };

let player = null;          // the running player (sample on landing, theirs after 'Play my recap')
let recap = null;           // the parsed reply
let hidden = new Set();     // slide ids switched off on the review screen
let music = null;           // { buffer } once loaded
let musicLoading = null;
let muted = false;
let sampleReady = null;     // resolves when the sample recap has loaded into the renderer
let video = null, images = null;   // finished exports, waiting for a second tap to share

// ---------- screens ----------

function show(id) {
  document.body.dataset.screen = id;
  for (const s of SCREENS) $(s).hidden = s !== id;
  const slot = $(id).querySelector('.slot');
  if (slot) slot.append(story);
  window.scrollTo(0, 0);
}

function startPlayer(withMusic, { loop = false, autoplay = true } = {}) {
  player?.destroy();
  const p = createPlayer(renderer, {
    canvas: stage, progressEl: $('progress'), music: withMusic,
    // the landing sample starts again after a short rest on its last frame
    onEnd: loop ? () => setTimeout(() => { if (player === p) p.play(); }, 1500) : null,
  });
  player = p;
  if (withMusic) p.muted = muted;
  if (autoplay) p.play();
  return p;
}

// Fetch the track once the visitor is heading for their own recap, not on every landing.
const fetchMusic = () => (musicLoading ??= loadMusic(MUSIC_URL).then(m => (music = m)));

// iOS only lets sound start inside a tap, so every tap and key press unlocks it (once is enough,
// but iOS can suspend it again when the tab goes to the background).
for (const type of ['click', 'touchend', 'keydown']) document.addEventListener(type, unlockAudio, { capture: true, passive: true });

// ---------- 1 landing ----------

let copiedTimer = 0;
$('copy-prompt').addEventListener('click', () => {
  fetchMusic();
  const copied = () => {
    $('copy-prompt').classList.add('copied');
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => $('copy-prompt').classList.remove('copied'), 2000);
  };
  // some in-app browsers block the clipboard: show the prompt so it can be copied by hand
  const byHand = () => {
    const box = $('prompt-fallback');
    box.value = PROMPT; $('copy-blocked').hidden = false;
    box.focus(); box.select();
  };
  if (!navigator.clipboard?.writeText) return byHand();
  navigator.clipboard.writeText(PROMPT).then(copied, byHand);
});
$('to-paste').addEventListener('click', () => { fetchMusic(); show('paste'); $('reply').focus(); });

// ---------- 2 paste ----------

$('paste-form').addEventListener('submit', e => {
  e.preventDefault();
  const f = $('paste-form'), result = parseReply($('reply').value);
  if (!result.ok) {
    $('paste-error').textContent = result.error;
    f.classList.add('bad');
    f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake');
    return;
  }
  f.classList.remove('bad');
  recap = result.recap;
  hidden = new Set();
  buildReview();
  show('review');
});
$('reply').addEventListener('input', () => $('paste-form').classList.remove('bad'));

// ---------- 3 review ----------

// what each slide will say, in a few words, so people know what they're switching off
function preview(s) {
  const d = s.data;
  switch (s.id) {
    case 'volume': return plural(d.messages, 'message', 'messages');
    case 'rhythm': return d.peakHour !== null ? `Busiest at ${fmtHour(d.peakHour)}` : 'Your day by the hour';
    case 'streak': return plural(d.longestStreakDays, 'day', 'days');
    case 'models': return d.models.map(m => m.name).join(', ');
    case 'tokens': return d.tokens === 1 ? '1 token' : `${fmtBig(d.tokens)} tokens`;
    case 'longest': return fmtDuration(d.minutes);
    case 'topics': return d.topics.map(t => t.topic).join(', ');
    case 'award': return d.title;
    default: return '';
  }
}

function buildReview() {
  const rows = [], slides = planSlides(recap, new Set()), switches = {};
  // the cost is printed on the tokens slide, so it is only offered when that slide exists
  if (recap.apiCostUSD && slides.some(s => s.id === 'tokens')) rows.push(['cost', `${fmtUSD(recap.apiCostUSD)} of API usage`]);
  for (const s of slides) {
    if (s.id !== 'intro' && s.id !== 'share') rows.push([s.id, preview(s)]);
  }
  $('slide-list').replaceChildren(...rows.map(([id, detail], i) => {
    const sw = el('input', { class: 'sw', type: 'checkbox', role: 'switch', 'aria-label': `Show ${slideTitle(id)}`, checked: true });
    const row = el('label', { class: 'row' }, el('div', {}, el('b', { text: slideTitle(id) }), el('small', { text: detail })), sw);
    row.style.setProperty('--i', i);   // rows arrive one after another
    sw.addEventListener('change', () => {
      if (sw.checked) hidden.delete(id); else hidden.add(id);
      row.classList.toggle('off', !sw.checked);
    });
    switches[id] = sw;
    return row;
  }));
  // switching Tokens off takes the cost with it
  if (switches.cost) switches.tokens.addEventListener('change', () => {
    const cost = switches.cost;
    if (!switches.tokens.checked && cost.checked) { cost.checked = false; cost.dispatchEvent(new Event('change')); }
    cost.disabled = !switches.tokens.checked;
  });
}

$('play').addEventListener('click', async () => {
  $('play').disabled = true;
  $('play-error').textContent = '';
  try {
    player?.destroy(); player = null;
    await sampleReady;   // never rejects: a sample that fails to load is just hidden
    await Promise.all([loadSlides(planSlides(recap, hidden), recap), fetchMusic()]);
    video = images = null;
    setLabel($('save-video'), 'Save video'); setLabel($('save-images'), 'Save images');
    show('player');
    startPlayer(music);
  } catch {
    $('play-error').textContent = "Your recap couldn't be drawn. Reload the page and try again.";
  } finally {
    $('play').disabled = false;
  }
});

// ---------- 4 player ----------

$('mute').addEventListener('click', () => {
  muted = !muted;
  $('mute').setAttribute('aria-pressed', muted);
  $('mute').setAttribute('aria-label', muted ? 'Play music' : 'Mute music');
  if (player) player.muted = muted;
});

$('to-save').addEventListener('click', () => {
  player?.destroy(); player = null;   // stop live playback so exports have the canvas to themselves
  $('video-detail').textContent = `${Math.round(renderer.duration)} s${music ? ', with music' : ''}`;
  $('images-detail').textContent = plural(renderer.count, 'image', 'images');
  show('save');
  showSummaryCard();
});

// keyboard: arrows skip, Space pauses and plays, while the player screen is showing
document.addEventListener('keydown', e => {
  if ($('player').hidden || !player || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowRight') player.next();
  else if (e.key === 'ArrowLeft') player.prev();
  else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); player.playing ? player.pause() : player.play(); }
  else return;
});

// ---------- 5 save ----------

const canShareFiles = files => !!navigator.canShare?.({ files });
// the save screen shows the summary card, settled; exports draw every frame through the same canvas, so redraw it after
const showSummaryCard = () => renderer.render(renderer.duration - 0.8);
function setLabel(btn, text) { rollLabel(btn.querySelector('.lab'), text); }

$('save-video').addEventListener('click', async () => {
  const btn = $('save-video');
  if (video) { await saveFiles(video); return; }   // second tap on a phone opens the share sheet
  if (stillRedrawing()) return;
  btn.disabled = true;
  $('video-note').hidden = true;
  $('video-progress').hidden = false; $('keep-open').hidden = false;
  const fill = $('video-progress').firstElementChild;
  try {
    const out = await exportVideo(renderer, music?.buffer ?? null, (f, total) => fill.style.setProperty('transform', `scaleX(${f / total})`));
    const file = [new File([out.blob], `claude-wrapped-${YEAR}.mp4`, { type: 'video/mp4' })];
    if (!out.hasAudio) { $('video-note').textContent = "This browser can't add music, so the video is silent."; $('video-note').hidden = false; }
    // a phone's share sheet needs a fresh tap after a long export, so the button becomes 'Share video'
    if (canShareFiles(file)) { video = file; setLabel(btn, 'Share video'); }
    else await saveFiles(file);
  } catch (err) {
    $('video-note').textContent = err.message === 'no-h264'
      ? "This browser can't make the video. Save the images, or try the latest Chrome or Safari."
      : "The video didn't save. Try again, or save the images.";
    $('video-note').hidden = false;
  } finally {
    btn.disabled = false;
    $('video-progress').hidden = true; $('keep-open').hidden = true;
    fill.style.setProperty('transform', 'scaleX(0)');
    showSummaryCard();
  }
});

$('save-images').addEventListener('click', async () => {
  const btn = $('save-images');
  if (images) { await saveFiles(images); return; }
  if (stillRedrawing()) return;
  btn.disabled = true;
  try {
    const blobs = await exportPngs(renderer);
    if (blobs.some(b => !b)) throw new Error('blank image');
    const files = blobs.map((b, i) => new File([b], `claude-wrapped-${YEAR}-${String(i + 1).padStart(2, '0')}.png`, { type: 'image/png' }));
    if (canShareFiles(files)) { images = files; setLabel(btn, 'Share images'); }
    else await saveFiles(files);
  } catch {
    $('video-note').textContent = "The images didn't save. Try again.";
    $('video-note').hidden = false;
  } finally {
    btn.disabled = false;
    showSummaryCard();
  }
});

// after the phone drops the GPU state there's a moment before it's rebuilt; saving then would give blank frames
function stillRedrawing() {
  if (!renderer.lost) return false;
  $('video-note').textContent = 'Your recap is still redrawing. Try again in a moment.';
  $('video-note').hidden = false;
  return true;
}

// back buttons
document.querySelectorAll('[data-to]').forEach(b => b.addEventListener('click', () => {
  const to = b.dataset.to;
  if (to === 'review') { player?.destroy(); player = null; }   // leaving the player stops it
  show(to);
  if (to === 'player') startPlayer(music);
}));

// Phones can drop the GPU's state when the app goes to the background. Rebuild it when it comes back,
// at the same moment of the recap.
stage.addEventListener('webglcontextlost', e => e.preventDefault());
stage.addEventListener('webglcontextrestored', async () => {
  const at = player?.t ?? 0, wasPlaying = !!player?.playing;
  const onPlayer = !$('player').hidden, onLanding = !$('landing').hidden;
  player?.destroy(); player = null;
  try {
    renderer = createRenderer(stage);
    if (lastLoad) await renderer.load(...lastLoad);
  } catch { return; }
  if (onPlayer) { const p = startPlayer(music, { autoplay: false }); p.seek(at); if (wasPlaying) p.play(); }
  else if (onLanding && !recap) startPlayer(null, { loop: true });
});

// ---------- start ----------

document.querySelectorAll('.lab').forEach(l => rollLabel(l));
fillArrows();
$('inapp').hidden = !inAppBrowser(navigator.userAgent);

// Smoke tests inject a recap before the page loads and skip straight to a paused player.
// Nothing a visitor does can set this.
async function startFromTest(raw) {
  recap = parseReply(JSON.stringify(raw)).recap;
  const slides = planSlides(recap, new Set());
  show('player');
  [music] = await Promise.all([loadMusic(MUSIC_URL), loadSlides(slides, recap)]);
  startPlayer(music, { autoplay: false });
  window.__recap = { renderer, player, music, recap, slides, ready: true };
}

async function startSample() {
  const sample = parseReply(await (await fetch('assets/sample.json')).text()).recap;
  await loadSlides(planSlides(sample, new Set()), sample);
  if (!recap) startPlayer(null, { loop: true });   // silent and looping until they make their own
}

// ?fps shows the live frame rate, for checking playback on phones before launch
if (new URLSearchParams(location.search).has('fps')) {
  const box = el('output', { class: 'fps' });
  document.body.append(box);
  let frames = 0, since = performance.now();
  const tick = now => {
    frames++;
    if (now - since >= 1000) { box.textContent = `${Math.round(frames * 1000 / (now - since))} fps`; frames = 0; since = now; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

if (!renderer) {
  $('nogl').hidden = false;
  $('to-paste').disabled = true;
  document.querySelector('.sample').hidden = true;
} else if (window.__RECAP_TEST__) startFromTest(window.__RECAP_TEST__.recap);
else sampleReady = startSample().catch(() => { document.querySelector('.sample').hidden = true; });
if (renderer) paintGlow(document.querySelector('.glow'));
