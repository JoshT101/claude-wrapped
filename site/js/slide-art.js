// What each slide shows: its heat-map look, palette and layers (text, bars, grid).
// Copy follows Josh's voice rules: Australian English, no em dashes, single quotes.
import { YEAR, CREDIT, FONT_COND } from './config.js';
import { textLayer, canvasLayer, wrapLines, W } from './layers.js';
import { fmtCount, fmtBig, fmtUSD, fmtHour, fmtDuration, plural, isEstimated, periodLabel, coveredDays, midSentence } from './derive.js';

// The heat-map pack's palettes, and the text colours that sit on each
const PALETTES = () => window.BG_PACKS.find(p => p.id === 'heatmap').palettes;
const INK = {
  violet: { ink: '#dcdbff', hero: '#a5a3f6', pack: 'Violet' },
  coral: { ink: '#f6dad4', hero: '#f29a8a', pack: 'Coral' },
  lime: { ink: '#e8f1d2', hero: '#b6d86c', pack: 'Lime' },
};

// The mode number bg.js uses for a heat-map look (packs are numbered from BG.STUDIO_FROM in load order)
export function modeFor(look) {
  let mode = window.BG.STUDIO_FROM;
  for (const p of window.BG_PACKS) {
    if (p.id === 'heatmap') return mode + p.names.indexOf(look);
    mode += p.frames.length;
  }
  throw new Error('heat-map pack not loaded');
}

const blurIn = at => ({ kind: 'blurIn', at });

export function buildChrome(gl, recap) {
  const ink = '#e4e3ff';
  return [
    pill(gl, `${YEAR} with ${recap.ai}`, ink),
    textLayer(gl, { lines: [CREDIT], weight: 600, size: 34, fill: ink, y: 1832, align: 'left', x: 64, anim: { kind: 'chrome' } }),
    textLayer(gl, { lines: ['Unofficial'], weight: 600, size: 30, fill: ink, alpha: .7, y: 1832, align: 'right', x: W - 64, anim: { kind: 'chrome' } }),
  ].map(l => Object.assign(l, { chrome: true }));
}

// The '2026 with Claude' pill at the top of every slide
function pill(gl, text, ink) {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  const font = '700 32px "Archivo", system-ui, sans-serif';
  x.font = font; x.letterSpacing = '1px';
  const w = Math.ceil(x.measureText(text).width) + 44, h = 58;
  c.width = w + 4; c.height = h + 4;
  x.font = font; x.letterSpacing = '1px';
  x.fillStyle = 'rgba(22,22,23,.55)'; x.strokeStyle = 'rgba(228,227,255,.7)'; x.lineWidth = 2;
  x.beginPath(); x.roundRect(2, 2, w, h, 8); x.fill(); x.stroke();
  x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, c.width / 2, c.height / 2 + 1);
  return Object.assign(canvasLayer(gl, c, [(W - c.width) / 2, 118 - c.height / 2, c.width, c.height], { kind: 'chrome' }),
    { text, drawW: w, maxW: W });
}

export function buildSlide(gl, spec, recap) {
  const ink = INK[spec.palette], palette = PALETTES()[ink.pack];
  const est = isEstimated(recap), about = s => (est ? 'About ' + s : s);
  const T = o => textLayer(gl, { weight: 700, size: 58, fill: ink.ink, ...o });
  // big numbers stay clear of the glowing edges on edge-lit looks
  const heroW = /edge|field/i.test(spec.look) ? 820 : 960;
  const hero = (text, y, at, size = 270) => T({ lines: [text], weight: 900, size, track: -8, fill: ink.hero, y, maxW: heroW, anim: blurIn(at) });
  const note = y => T({ lines: ['Estimated by Claude'], weight: 600, size: 30, alpha: .65, y, anim: blurIn(1.4) });
  const layers = [];
  const d = spec.data;

  switch (spec.id) {
    case 'intro': {
      layers.push(T({ lines: [String(YEAR)], weight: 900, size: 300, track: -10, fill: ink.hero, align: 'left', x: 96, y: 600, anim: blurIn(2.9) }));
      layers.push(T({ lines: [`with ${d.ai}`], weight: 800, size: 110, align: 'left', x: 100, y: 790, anim: blurIn(3.1) }));
      if (d.period !== String(YEAR)) layers.push(T({ lines: [d.period], weight: 600, size: 52, alpha: .85, align: 'left', x: 104, y: 900, anim: blurIn(3.3) }));
      break;
    }
    case 'volume': {
      const period = periodLabel(recap) === String(YEAR) ? 'messages this year' : `messages ${periodLabel(recap)}`;
      layers.push(T({ lines: [`You and ${recap.ai} traded`], y: 560, anim: blurIn(.3) }));
      layers.push(hero(about(fmtCount(d.messages)), 790, .5));
      layers.push(T({ lines: [period], y: 990, anim: blurIn(.7) }));
      const parts = [d.sessions !== null && plural(d.sessions, 'session', 'sessions'), d.activeDays !== null && plural(d.activeDays, 'active day', 'active days')].filter(Boolean);
      if (parts.length) layers.push(T({ lines: [parts.join(' across ')], weight: 500, size: 44, alpha: .85, y: 1140, anim: blurIn(1.15) }));
      if (est) layers.push(note(1260));
      break;
    }
    case 'rhythm': {
      layers.push(T({ lines: ['Your busiest hour'], y: 420, anim: blurIn(.3) }));
      layers.push(hero(about(fmtHour(d.peakHour ?? peakOf(d.hourCounts))), 590, .5, 220));
      if (d.hourCounts) layers.push(...bars(gl, d.hourCounts, d.peakHour ?? peakOf(d.hourCounts), palette, ink));
      if (est) layers.push(note(1500));
      break;
    }
    case 'streak': {
      layers.push(T({ lines: ['Your longest streak'], y: 480, anim: blurIn(.3) }));
      layers.push(hero(plural(d.longestStreakDays, 'day', 'days'), 690, .5, 210));
      layers.push(streakGrid(gl, d.days, palette, ink));
      if (recap.activeDays !== null) {
        const when = periodLabel(recap) === String(YEAR) ? 'this year' : periodLabel(recap);
        layers.push(T({ lines: [`${plural(recap.activeDays, 'active day', 'active days')} ${when}`], weight: 500, size: 44, alpha: .85, y: 1150, anim: blurIn(1.15) }));
      }
      break;
    }
    case 'models': {
      const [top, ...rest] = d.models;
      layers.push(T({ lines: ['Your main model'], y: 640, anim: blurIn(.3) }));
      layers.push(hero(top.name, 800, .5, 150));
      layers.push(T({ lines: [`${Math.round(top.share * 100)}% of what ${recap.ai} wrote for you`], weight: 600, size: 44, y: 950, anim: blurIn(.7) }));
      rest.forEach((m, k) => layers.push(T({ lines: [`${m.name}  ${Math.round(m.share * 100)}%`], weight: 500, size: 42, alpha: .8, y: 1070 + k * 64, anim: blurIn(1 + k * .1) })));
      break;
    }
    case 'tokens': {
      layers.push(T({ lines: [`${recap.ai} worked through`], y: 560, anim: blurIn(.3) }));
      layers.push(hero(about(fmtBig(d.tokens)), 780, .5, 190));
      layers.push(T({ lines: ['tokens for you'], y: 950, anim: blurIn(.7) }));
      if (d.cost !== null) layers.push(T({ lines: [`Your plan covered about ${fmtUSD(d.cost)}`, 'of API usage'], weight: 500, size: 46, lh: 1.3, alpha: .9, y: 1130, anim: blurIn(1.15) }));
      break;
    }
    case 'longest': {
      layers.push(T({ lines: ['Your longest session'], y: 640, anim: blurIn(.3) }));
      layers.push(hero(about(fmtDuration(d.minutes)), 800, .5, 170));
      if (d.messages !== null) layers.push(T({ lines: [`${plural(d.messages, 'message', 'messages')} in one sitting`], weight: 500, size: 46, alpha: .9, y: 960, anim: blurIn(.7) }));
      break;
    }
    case 'topics': {
      layers.push(T({ lines: ['What you talked about'], size: 54, y: 1270, anim: blurIn(.3) }));
      d.topics.forEach((t, k) => {
        layers.push(T({ lines: [t.topic], weight: 800, size: 64, maxW: 780, y: 1370 + k * 150, anim: blurIn(.6 + k * .2) }));
        if (t.typicalAsk) layers.push(T({ lines: [`'${t.typicalAsk}'`], weight: 500, size: 36, alpha: .75, maxW: 780, y: 1425 + k * 150, anim: blurIn(.7 + k * .2) }));
      });
      break;
    }
    case 'award': {
      layers.push(T({ lines: ['Your chat personality'], size: 54, y: 470, anim: blurIn(.25) }));
      layers.push(T({ lines: d.title.toUpperCase().split(' '), family: FONT_COND, italic: true, weight: 700, size: 210, lh: .92,
        fill: palette[0], stroke: palette[3], strokeW: 5, glow: true, maxW: 780, y: 860, anim: blurIn(.5) }));
      if (d.why) layers.push(T({ lines: wrapLines(d.why, { size: 44, weight: 500 }, 780), weight: 500, size: 44, lh: 1.3, maxW: 780, y: 1290, anim: blurIn(1.15) }));
      if (d.signatureLine) layers.push(T({ lines: [`'${d.signatureLine}'`], weight: 500, size: 38, alpha: .75, maxW: 780, y: 1440, anim: blurIn(1.4) }));
      break;
    }
    case 'share': {
      layers.push(T({ lines: [`My ${periodLabel(recap) === String(YEAR) ? YEAR : periodLabel(recap)} with ${recap.ai}`], size: 60, y: 330, anim: blurIn(.3) }));
      const cells = [
        [recap.messages, 'messages', fmtCount], [recap.activeDays, 'active days', fmtCount],
        [recap.longestStreakDays, 'day streak', fmtCount], [recap.tokens, 'tokens', fmtBig], [recap.sessions, 'sessions', fmtCount],
      ].filter(([v]) => v !== null && recap.source !== 'guess').slice(0, 4);
      cells.forEach(([v, label, fmt], k) => {
        const cx = k % 2 ? 780 : 300, cy = 560 + Math.floor(k / 2) * 250;
        layers.push(T({ lines: [about(fmt(v))], weight: 900, size: 110, track: -3, fill: ink.hero, x: cx, y: cy, maxW: 420, anim: blurIn(.5 + k * .1) }));
        layers.push(T({ lines: [label], weight: 600, size: 34, alpha: .8, x: cx, y: cy + 85, maxW: 420, anim: blurIn(.6 + k * .1) }));
      });
      const below = cells.length ? 560 + Math.ceil(cells.length / 2) * 250 : 600;
      if (recap.personality.title) layers.push(T({ lines: [recap.personality.title.toUpperCase()], family: FONT_COND, italic: true, weight: 700, size: 110,
        fill: palette[0], stroke: palette[3], strokeW: 4, glow: true, maxW: 860, y: below + 40, anim: blurIn(1) }));
      if (recap.topTopics[0]) layers.push(T({ lines: [`Mostly ${midSentence(recap.topTopics[0].topic)}`], weight: 600, size: 46, maxW: 860, y: below + 190, anim: blurIn(1.2) }));
      if (est) layers.push(note(below + 290));
      break;
    }
  }
  return { mode: modeFor(spec.look), palette, layers };
}

const peakOf = counts => counts.indexOf(Math.max(...counts));

// Seven bars centred on the peak hour. Each bar is its own layer so they rise one after another;
// the peak bar is filled with the slide's heat colours.
function bars(gl, counts, peak, palette, ink) {
  const hours = [-3, -2, -1, 0, 1, 2, 3].map(k => (peak + k + 24) % 24);
  const max = Math.max(...hours.map(h => counts[h]), 1);
  const slot = 120, barW = 76, baseY = 1330, maxH = 520, left = (W - slot * 7) / 2;
  const out = hours.map((h, k) => {
    const bh = Math.max(8, Math.round(counts[h] / max * maxH));
    const c = document.createElement('canvas'); c.width = barW; c.height = bh;
    const x = c.getContext('2d');
    if (h === peak) {
      const g = x.createLinearGradient(0, bh, 0, 0);
      palette.slice(2).forEach((col, i, a) => g.addColorStop(i / (a.length - 1), col));
      x.fillStyle = g;
    } else { x.fillStyle = ink.ink; x.globalAlpha = .32; }
    x.beginPath(); x.roundRect(0, 0, barW, bh, [10, 10, 0, 0]); x.fill();
    return Object.assign(canvasLayer(gl, c, [left + k * slot + (slot - barW) / 2, baseY - bh, barW, bh], { kind: 'rise', at: .8 + k * .06 }), { text: 'bar' });
  });
  // the hour labels under the bars
  const c = document.createElement('canvas'); c.width = slot * 7; c.height = 60;
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle';
  hours.forEach((h, k) => {
    x.font = `${h === peak ? 800 : 600} 26px "Archivo", system-ui, sans-serif`;
    x.fillStyle = ink.ink; x.globalAlpha = h === peak ? 1 : .6;
    x.fillText(fmtHour(h), slot * (k + .5), 30);
  });
  out.push(Object.assign(canvasLayer(gl, c, [left, baseY + 14, c.width, c.height], { kind: 'fade', at: 1.1 }), { text: 'hour labels' }));
  return out;
}

// One cell per covered day, a column per week; the longest run of active days glows in the hottest colour.
function streakGrid(gl, days, palette, ink) {
  const cols = Math.ceil(days.length / 7), gap = 4;
  const cell = Math.min(22, Math.floor((900 + gap) / cols) - gap);
  const c = document.createElement('canvas');
  c.width = cols * (cell + gap) - gap; c.height = 7 * (cell + gap) - gap;
  const x = c.getContext('2d');
  // find the longest run of active days in the string itself
  let best = [0, -1], start = 0;
  for (let i = 0; i <= days.length; i++) {
    if (i === days.length || days[i] === '0') { if (i - start > best[1] - best[0] + 1) best = [start, i - 1]; start = i + 1; }
  }
  for (let i = 0; i < days.length; i++) {
    const v = +days[i], inRun = i >= best[0] && i <= best[1];
    x.fillStyle = inRun ? palette[6] : v ? palette[3] : ink.ink;
    x.globalAlpha = inRun ? 1 : v ? .25 + v / 9 * .6 : .1;
    x.beginPath(); x.roundRect(Math.floor(i / 7) * (cell + gap), (i % 7) * (cell + gap), cell, cell, 3); x.fill();
  }
  return Object.assign(canvasLayer(gl, c, [(W - c.width) / 2, 880, c.width, c.height], { kind: 'reveal', at: .9 }), { text: 'streak grid' });
}

export { coveredDays };
