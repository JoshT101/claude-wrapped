// What each slide shows: its heat-map look, palette and layers (text, bars, grid, card pack).
// Wrapped-style: one colour per slide, a wide heavy headline, a dimmer subline in the same hue.
// Copy follows Josh's voice rules: Australian English, no em dashes, single quotes.
import { YEAR, CREDIT, FONT_WIDE, FONT_FIGURES, FONT_TEXT, FONT_LOGO } from './config.js';
import { textLayer, countLayer, canvasLayer, wrapLines, fitSize, drawLines, fontFor, W } from './layers.js';
import { fmtCount, fmtBig, fmtUSD, fmtHour, fmtDuration, plural, isEstimated, periodLabel, coveredDays, midSentence, shareTitle } from './derive.js';

// The heat-map pack's palettes, and the text colours sampled from Wrapped that sit on each
const PALETTES = () => window.BG_PACKS.find(p => p.id === 'heatmap').palettes;
const INK = {
  violet: { hero: '#a0a0f4', sub: '#8c8cd8', pack: 'Violet' },
  coral: { hero: '#f49488', sub: '#cf7d72', pack: 'Coral' },
  lime: { hero: '#ccec74', sub: '#a8c45f', pack: 'Lime' },
};
const CREAM = '#f4f1ea', CARD_INK = '#17151f';

// The holographic finish on the card pack and the card: two slow mesh gradients
export const FOILS = {
  a: { seed: .71, palette: ['#c4ecff', '#f4c8ff', '#d8f7a4', '#ffe2bd'] },
  b: { seed: .33, palette: ['#ffd9c2', '#c9c0ff', '#bff2e6', '#f7f0b8'] },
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

const blurIn = (at, more) => ({ kind: 'blurIn', at, ...more });

// The jt. logo top centre, like Spotify's mark in Wrapped, and the credit along the bottom
export function buildChrome(gl) {
  const credit = o => textLayer(gl, { weight: 500, size: 28, fill: '#ffffff', alpha: .5, y: 1842, anim: { kind: 'chrome' }, ...o });
  return [
    logo(gl),
    credit({ lines: [CREDIT], align: 'left', x: 64 }),
    credit({ lines: ['Unofficial'], align: 'right', x: W - 64 }),
  ].map(l => Object.assign(l, { chrome: true }));
}

// Josh's mark: 'jt' in Geist 400 and a round full stop .18em wide, set .05em after the t
function logo(gl) {
  const size = 68, c = document.createElement('canvas'), x = c.getContext('2d');
  const font = `400 ${size}px "${FONT_LOGO}", system-ui, sans-serif`;
  x.font = font; x.letterSpacing = `${-.03 * size}px`;
  const textW = x.measureText('jt').width, dot = .18 * size, gap = .05 * size;
  c.width = Math.ceil(textW + gap + dot + 40); c.height = size + 40;
  x.font = font; x.letterSpacing = `${-.03 * size}px`; x.fillStyle = '#ffffff'; x.textBaseline = 'alphabetic';
  const base = 20 + size * .78;
  x.fillText('jt', 20, base);
  x.beginPath(); x.arc(20 + textW + gap + dot / 2, base - dot / 2, dot / 2, 0, Math.PI * 2); x.fill();
  return Object.assign(canvasLayer(gl, c, [(W - c.width) / 2, 118 - c.height / 2, c.width, c.height], { kind: 'chrome' }), { text: 'jt.' });
}

// Stacks blocks down the middle of the frame: each { h, gap, make(y) } is placed so the whole column centres on cy
function column(blocks, cy = 960) {
  const height = blocks.reduce((sum, b, k) => sum + b.h + (k ? b.gap ?? 0 : 0), 0);
  let y = cy - height / 2;
  return blocks.map((b, k) => { y += k ? b.gap ?? 0 : 0; const layer = b.make(y + b.h / 2); y += b.h; return layer; }).flat();
}

export function buildSlide(gl, spec, recap) {
  const ink = INK[spec.palette], palette = PALETTES()[ink.pack];
  const est = isEstimated(recap);
  const d = spec.data;
  const fullYear = periodLabel(recap) === String(YEAR), when = fullYear ? 'this year' : periodLabel(recap);

  // the type: a wide heavy headline, the subline at normal width in a dimmer shade, big numbers wide
  const headline = (text, at, more) => {
    const lines = wrapLines(text, { size: 64, weight: 800, family: FONT_WIDE }, 860, 3);
    return { h: lines.length * 64 * 1.12, gap: 0, make: y => textLayer(gl, { lines, weight: 800, size: 64, family: FONT_WIDE, lh: 1.12, fill: ink.hero, maxW: 860, y, anim: blurIn(at, more) }) };
  };
  const sub = (text, at, gap = 28, more) => {
    const lines = wrapLines(text, { size: 38, weight: 500 }, 860, 2);
    return { h: lines.length * 38 * 1.35, gap, make: y => textLayer(gl, { lines, weight: 500, size: 38, lh: 1.35, fill: ink.sub, maxW: 860, y, anim: blurIn(at, more) }) };
  };
  const big = (text, at, size, gap = 20) => ({ h: size * 1.05, gap, make: y => textLayer(gl, { lines: [text], weight: 800, size, family: FONT_WIDE, track: -.03 * size, lh: 1.05, fill: ink.hero, maxW: 900, y, anim: blurIn(at) }) });
  const word = (text, at, size, gap) => ({ h: size * 1.15, gap, make: y => textLayer(gl, { lines: [text], weight: 800, size, family: FONT_WIDE, fill: ink.hero, maxW: 860, y, anim: blurIn(at) }) });
  const note = y => textLayer(gl, { lines: ['Estimated by Claude'], weight: 500, size: 30, fill: ink.sub, alpha: .8, y, anim: blurIn(2) });

  const layers = [];
  let foils = [];

  switch (spec.id) {
    case 'intro': {
      const line = fullYear ? `Here's your ${YEAR} with ${d.ai}.` : `Here's your ${YEAR} with ${d.ai}, ${d.period}.`;
      layers.push(...column([headline('Buckle up.', .3), sub(line, .9)]));
      break;
    }
    case 'volume': {
      // first a sentence, then it makes way for the number counting up. The sentence has gone (2.8 s)
      // before the number arrives, so the two never sit on top of each other.
      layers.push(...column([headline(`You kept ${recap.ai} busy ${when}`, .2, { out: 2 }), sub('We kept a tally.', .6, 28, { out: 2 })]));
      const perDay = d.activeDays ? `That's about ${fmtCount(Math.round(d.messages / d.activeDays))} on every day you showed up.`
        : d.sessions !== null ? `Across ${plural(d.sessions, 'session', 'sessions')}.` : '';
      const count = { h: 190 * 1.05, gap: 14, make: y => countLayer(gl, { to: d.messages, fmt: fmtCount, weight: 800, size: 190, family: FONT_FIGURES,
        track: -5.7, lh: 1.05, fill: ink.hero, maxW: 900, y, anim: blurIn(2.8), count: { at: 3.1, dur: 2.2 } }) };
      layers.push(...column([word(est ? 'About' : 'Nice', 2.8, 48, 0), count, word('messages', 3.5, 56, 20), ...(perDay ? [sub(perDay, 4.1)] : [])]));
      if (est) layers.push(note(1500));
      break;
    }
    case 'rhythm': {
      const peak = d.peakHour ?? peakOf(d.hourCounts);
      layers.push(...column([headline('Your busiest hour', .3), big(fmtHour(peak), .9, 200)], d.hourCounts ? 520 : 960));
      if (d.hourCounts) layers.push(...bars(gl, d.hourCounts, peak, ink));
      if (est) layers.push(note(1560));
      break;
    }
    case 'streak': {
      layers.push(...column([headline('Your longest streak', .3), big(plural(d.longestStreakDays, 'day', 'days'), .9, 190)], 600));
      layers.push(streakGrid(gl, d.days, ink));
      if (recap.activeDays !== null) layers.push(...column([sub(`${plural(recap.activeDays, 'active day', 'active days')} ${when}`, 2.1)], 1200));
      break;
    }
    case 'models': {
      const [top, ...rest] = d.models;
      layers.push(...column([
        headline('Your main model', .3), big(top.name, .9, 140),
        sub(`${Math.round(top.share * 100)}% of what ${recap.ai} wrote for you`, 1.6),
        ...rest.map((m, k) => ({ ...sub(`${m.name}  ${Math.round(m.share * 100)}%`, 2.3 + k * .3, k ? 6 : 40) })),
      ]));
      break;
    }
    case 'tokens': {
      layers.push(...column([
        headline(`${recap.ai} worked through`, .3), big(est ? `About ${fmtBig(d.tokens)}` : fmtBig(d.tokens), .9, 190),
        word('tokens for you', 1.6, 56, 10),
        ...(d.cost !== null ? [sub(`Your plan covered about ${fmtUSD(d.cost)} of API usage.`, 2.3, 34)] : []),
      ]));
      break;
    }
    case 'longest': {
      layers.push(...column([
        headline('Your longest session', .3), big(est ? `About ${fmtDuration(d.minutes)}` : fmtDuration(d.minutes), .9, 170),
        ...(d.messages !== null ? [sub(`${plural(d.messages, 'message', 'messages')} in one sitting`, 1.6)] : []),
      ]));
      break;
    }
    case 'topics': {
      // ranked, like Wrapped's top songs: the number in the slide's colour, the topic in cream
      const rows = d.topics.slice(0, 3).map((t, k) => ({
        h: t.typicalAsk ? 108 : 62, gap: k ? 54 : 70,
        make: y => {
          const top = y - (t.typicalAsk ? 108 : 62) / 2, at = 1 + k * .7;
          const out = [
            textLayer(gl, { lines: [String(k + 1)], weight: 800, size: 84, family: FONT_WIDE, fill: ink.hero, align: 'left', x: 110, y: top + 30, maxW: 100, anim: blurIn(at) }),
            textLayer(gl, { lines: [t.topic], weight: 800, size: 50, family: FONT_WIDE, fill: CREAM, align: 'left', x: 220, y: top + 31, maxW: 750, anim: blurIn(at) }),
          ];
          if (t.typicalAsk) out.push(textLayer(gl, { lines: [`'${t.typicalAsk}'`], weight: 500, size: 32, fill: CREAM, alpha: .6, align: 'left', x: 220, y: top + 88, maxW: 750, anim: blurIn(at) }));
          return out;
        },
      }));
      layers.push(...column([headline('What you kept coming back to', .3), ...rows]));
      break;
    }
    case 'award': {
      // the holographic pack rises in, its strip tears off, it drops away, and the card turns over
      const rect = [W / 2 - 350, 960 - 500, 700, 1000];
      const g = role => ({ kind: 'group', role });
      const front = cardFront(recap), back = d.flip ? cardBack(recap) : null;
      layers.push(shadowLayer(gl, rect, g('card')));
      layers.push(foil('a', rect, g('front')), canvasLayer(gl, front, rect, g('front')));
      if (back) layers.push(foil('b', rect, g('back')), canvasLayer(gl, back, rect, g('back')));
      layers.push(shadowLayer(gl, rect, g('pack')), foil('a', rect, g('pack')), canvasLayer(gl, packFace(), rect, g('pack')));
      const strip = [rect[0], rect[1], 700, 110];
      layers.push(Object.assign(foil('a', strip, g('strip')), { uv: [0, 0, 1, .11], round: [30, 30, 0, 0] }), canvasLayer(gl, stripLine(), strip, g('strip')));
      layers.forEach(l => { l.text ||= 'card'; });
      foils = d.flip ? ['a', 'b'] : ['a'];
      break;
    }
    case 'share': {
      // the summary: the title, then the card's front, already out of the pack
      const k = .82, rect = [W / 2 - 350, 1030 - 500, 700, 1000];
      layers.push(...column([headline(shareTitle(recap), .3)], 1030 - 500 * k - 90));
      const a = blurIn(.9, { scale: k });
      layers.push(shadowLayer(gl, rect, a), foil('a', rect, a), Object.assign(canvasLayer(gl, cardFront(recap), rect, a), { text: 'summary card' }));
      foils = ['a'];
      break;
    }
  }
  return { mode: modeFor(spec.look), palette, mask: spec.mask, secs: spec.secs, still: spec.still, flip: !!d.flip, foils, layers };
}

const peakOf = counts => counts.indexOf(Math.max(...counts));

// A layer that shows one of the holographic finishes, with the card's rounded corners
const foil = (src, rect, anim) => ({ tex: null, src, rect, anim, uv: [0, 0, 1, 1], round: [30, 30, 30, 30], texW: 280, texH: 400, text: 'foil', drawW: 0, maxW: Infinity });

// The soft shadow under the pack and the card (0 50px 110px, 60% black), centred on the card
function shadowLayer(gl, rect, anim) {
  const m = 170, c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = rect[2] + m * 2; c.height = rect[3] + m * 2;
  x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 110; x.shadowOffsetX = 10000; x.shadowOffsetY = 50;
  x.beginPath(); x.roundRect(m - 10000, m, rect[2], rect[3], 30); x.fill();
  return Object.assign(canvasLayer(gl, c, [rect[0] - m, rect[1] - m, c.width, c.height], anim), { text: 'shadow' });
}

// ---------- the card pack and the card faces, drawn in dark ink over the foil ----------
const label = (x, text, lx, y, align = 'left') => {
  x.font = fontFor({ weight: 800, family: FONT_WIDE }, 26); x.letterSpacing = '2px';
  x.textAlign = align; x.textBaseline = 'middle'; x.fillStyle = CARD_INK; x.fillText(text.toUpperCase(), lx, y);
};
const face = () => { const c = document.createElement('canvas'); c.width = 700; c.height = 1000; return [c, c.getContext('2d')]; };

function packFace() {
  const [c, x] = face();
  drawLines(x, { lines: ['Your', 'Claude', 'personality'], weight: 800, family: FONT_WIDE, fill: CARD_INK, align: 'left', lh: .92, track: -1.9 }, 76, 64, 170);
  x.save(); x.translate(700 - 34 - 22, 140); x.rotate(Math.PI / 2);
  x.font = fontFor({ weight: 800, family: FONT_WIDE }, 34); x.letterSpacing = '1px'; x.textBaseline = 'middle'; x.fillStyle = CARD_INK;
  x.fillText(`${YEAR} WRAPPED`, 0, 0); x.restore();
  label(x, "Collector's card", 64, 1000 - 70 - 13); label(x, '1 of 1', 700 - 140, 1000 - 70 - 13, 'right');
  return c;
}

function stripLine() {
  const c = document.createElement('canvas'); c.width = 700; c.height = 110;
  const x = c.getContext('2d');
  x.strokeStyle = 'rgba(23,21,31,.35)'; x.lineWidth = 4; x.setLineDash([12, 10]);
  x.beginPath(); x.moveTo(0, 108); x.lineTo(700, 108); x.stroke();
  return c;
}

// The front: what kind of Claude user you are, why, and up to three numbers
function cardFront(recap) {
  const [c, x] = face(), pad = 60, inner = 700 - pad * 2;
  label(x, 'Claude wrapped', pad, pad + 13); label(x, String(YEAR), 700 - pad, pad + 13, 'right');
  const title = recap.personality.title || (recap.topTopics[0] ? `Mostly ${midSentence(recap.topTopics[0].topic)}` : `${YEAR} with ${recap.ai}`);
  const counted = recap.source !== 'guess';
  const stats = [
    counted && recap.messages !== null && ['Messages', fmtCount(recap.messages)],
    counted && recap.longestStreakDays !== null && ['Streak', plural(recap.longestStreakDays, 'day', 'days')],
    recap.models[0] && ['Main model', recap.models[0].name],
  ].filter(Boolean);

  let bottom = 1000 - pad;
  if (stats.length) {
    const cellW = (inner - 18 * (stats.length - 1)) / stats.length;
    stats.forEach(([name, value], k) => {
      const cx = pad + k * (cellW + 18);
      x.globalAlpha = .6; label(x, name, cx, bottom - 64 - 10); x.globalAlpha = 1;
      const v = { lines: [value], weight: 800, family: FONT_WIDE, fill: CARD_INK, align: 'left', track: 0 };
      drawLines(x, v, fitSize({ ...v, size: 34 }, cellW).size, cx, bottom - 44);
    });
    bottom -= 92;
    x.fillStyle = 'rgba(23,21,31,.3)'; x.fillRect(pad, bottom - 30, inner, 3);
    bottom -= 74;
  }
  if (recap.personality.why) {
    const why = { lines: wrapLines(recap.personality.why, { size: 32, weight: 500 }, inner, 4), weight: 500, fill: CARD_INK, align: 'left', lh: 1.32 };
    const size = fitSize({ ...why, size: 32 }, inner).size, h = why.lines.length * size * 1.32;
    drawLines(x, why, size, pad, bottom - h); bottom -= h + 30;
  }
  const t = { lines: wrapLines(title, { size: 84, weight: 800, family: FONT_WIDE }, inner, 3), weight: 800, family: FONT_WIDE, fill: CARD_INK, align: 'left', lh: .93, track: -2 };
  const size = fitSize({ ...t, size: 84 }, inner).size;
  drawLines(x, t, size, pad, bottom - t.lines.length * size * .93);
  return c;
}

// The back: the line you say a lot, with when and what you mostly worked on
function cardBack(recap) {
  const [c, x] = face(), pad = 60, inner = 700 - pad * 2;
  label(x, 'Says it a lot', pad, pad + 13); label(x, '1 of 1', 700 - pad, pad + 13, 'right');
  const q = { lines: wrapLines(`'${recap.signatureLine}'`, { size: 76, weight: 800, family: FONT_WIDE }, inner, 5), weight: 800, family: FONT_WIDE, fill: CARD_INK, align: 'left', lh: 1.02, track: -1.5 };
  const size = fitSize({ ...q, size: 76 }, inner).size, h = q.lines.length * size * 1.02;
  drawLines(x, q, size, pad, 500 - h / 2);
  const bits = [
    recap.source !== 'guess' && recap.peakHour !== null && `Busiest at ${fmtHour(recap.peakHour)}.`,
    recap.topTopics[0] && `Mostly ${midSentence(recap.topTopics[0].topic)}.`,
  ].filter(Boolean);
  if (bits.length) {
    const sig = { lines: wrapLines(bits.join(' '), { size: 30, weight: 500 }, inner, 2), weight: 500, fill: CARD_INK, alpha: .7, align: 'left', lh: 1.3 };
    const s = fitSize({ ...sig, size: 30 }, inner).size;
    drawLines(x, sig, s, pad, 1000 - pad - sig.lines.length * s * 1.3);
  }
  return c;
}

// ---------- charts ----------

// Seven bars centred on the peak hour. Each bar is its own layer so they rise one after another;
// the peak bar is in the slide's colour.
function bars(gl, counts, peak, ink) {
  const hours = [-3, -2, -1, 0, 1, 2, 3].map(k => (peak + k + 24) % 24);
  const max = Math.max(...hours.map(h => counts[h]), 1);
  const slot = 120, barW = 76, baseY = 1400, maxH = 520, left = (W - slot * 7) / 2;
  const out = hours.map((h, k) => {
    const bh = Math.max(8, Math.round(counts[h] / max * maxH));
    const c = document.createElement('canvas'); c.width = barW; c.height = bh;
    const x = c.getContext('2d');
    x.fillStyle = h === peak ? ink.hero : CREAM; x.globalAlpha = h === peak ? 1 : .22;
    x.beginPath(); x.roundRect(0, 0, barW, bh, [10, 10, 0, 0]); x.fill();
    return Object.assign(canvasLayer(gl, c, [left + k * slot + (slot - barW) / 2, baseY - bh, barW, bh], { kind: 'rise', at: 1.5 + k * .08 }), { text: 'bar' });
  });
  const c = document.createElement('canvas'); c.width = slot * 7; c.height = 60;
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle';
  hours.forEach((h, k) => {
    x.font = fontFor({ weight: h === peak ? 700 : 500, family: FONT_TEXT }, 26);
    x.fillStyle = h === peak ? ink.hero : CREAM; x.globalAlpha = h === peak ? 1 : .6;
    x.fillText(fmtHour(h), slot * (k + .5), 30);
  });
  out.push(Object.assign(canvasLayer(gl, c, [left, baseY + 14, c.width, c.height], { kind: 'fade', at: 2.1 }), { text: 'hour labels' }));
  return out;
}

// One cell per covered day, a column per week; the longest run of active days is in the slide's colour.
function streakGrid(gl, days, ink) {
  const cols = Math.ceil(days.length / 7), gap = 4;
  const cell = Math.min(22, Math.floor((900 + gap) / cols) - gap);
  const c = document.createElement('canvas');
  c.width = cols * (cell + gap) - gap; c.height = 7 * (cell + gap) - gap;
  const x = c.getContext('2d');
  let best = [0, -1], start = 0;
  for (let i = 0; i <= days.length; i++) {
    if (i === days.length || days[i] === '0') { if (i - start > best[1] - best[0] + 1) best = [start, i - 1]; start = i + 1; }
  }
  for (let i = 0; i < days.length; i++) {
    const v = +days[i], inRun = i >= best[0] && i <= best[1];
    x.fillStyle = inRun ? ink.hero : CREAM;
    x.globalAlpha = inRun ? 1 : v ? .12 + v / 9 * .35 : .06;
    x.beginPath(); x.roundRect(Math.floor(i / 7) * (cell + gap), (i % 7) * (cell + gap), cell, cell, 3); x.fill();
  }
  return Object.assign(canvasLayer(gl, c, [(W - c.width) / 2, 880, c.width, c.height], { kind: 'reveal', at: 1.5 }), { text: 'streak grid' });
}

export { coveredDays };
