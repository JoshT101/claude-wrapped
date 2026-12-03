// Which slides a recap gets, in order, with the look, palette and data each one draws.
import { coveredDays, isEstimated, periodLabel } from './derive.js';

// Where each slide starts on the clock, and how long the whole recap runs.
export function timeline(specs) {
  const starts = [];
  let total = 0;
  for (const s of specs) { starts.push(total); total += s.secs; }
  return { starts, total };
}

const TITLES = {
  intro: 'Intro', volume: 'Messages', rhythm: 'Time of day', streak: 'Streak', models: 'Models',
  tokens: 'Tokens', cost: 'API cost', longest: 'Longest session', topics: 'Topics',
  award: 'Personality', share: 'Summary card',
};
export const slideTitle = id => TITLES[id];

export function planSlides(recap, hidden = new Set()) {
  const counted = recap.source !== 'guess';
  const days = coveredDays(recap);
  const cost = recap.apiCostUSD && !hidden.has('cost') ? recap.apiCostUSD : null;

  const flip = recap.signatureLine !== '';

  // [id, look, palette, edge mask, seconds, shown?, data]. The mask keeps the glow to the edges:
  // m-tb top and bottom, m-low bottom only, m-high top only.
  const table = [
    ['intro', 'Heat edge', 'violet', 'm-tb', 5, true, { ai: recap.ai, period: periodLabel(recap) }],
    ['volume', 'Heat edge', 'lime', 'm-low', 7, recap.messages !== null && counted,
      { messages: recap.messages, sessions: recap.sessions, activeDays: recap.activeDays, estimated: isEstimated(recap) }],
    ['rhythm', 'Heat burst', 'coral', 'm-high', 5, recap.hourCounts !== null || (recap.peakHour !== null && counted),
      { hourCounts: recap.hourCounts, peakHour: recap.peakHour }],
    ['streak', 'Heat edge', 'lime', 'm-tb', 5, recap.days !== null && days >= 60 && recap.longestStreakDays !== null,
      { days: recap.days, from: recap.from, longestStreakDays: recap.longestStreakDays }],
    ['models', 'Heat rings', 'violet', 'm-tb', 5, recap.models.length >= 1, { models: recap.models }],
    ['tokens', 'Heat burst', 'coral', 'm-high', 5, recap.tokens !== null, { tokens: recap.tokens, cost }],
    ['longest', 'Heat field', 'lime', 'm-low', 5, recap.longestSession.minutes >= 10, { ...recap.longestSession }],
    ['topics', 'Heat burst', 'coral', 'm-high', 6, recap.topTopics.length >= 1, { topics: recap.topTopics }],
    ['award', 'Heat rings', 'violet', 'm-tb', flip ? 9 : 7, recap.personality.title !== '',
      { title: recap.personality.title, why: recap.personality.why, signatureLine: recap.signatureLine, flip }],
    ['share', 'Heat field', 'violet', 'm-tb', 6, true, { recap, cost }],
  ];

  // the settled frame, used for the PNGs: after the count-up, and on the card's back once it has turned
  const still = (id, secs) => (id === 'volume' ? 5.6 : id === 'award' ? secs - .8 : 3.6);
  return table
    .filter(([id, , , , , shown]) => shown && (id === 'intro' || id === 'share' || !hidden.has(id)))
    .map(([id, look, palette, mask, secs, , data]) => ({ id, look, palette, mask, secs, still: still(id, secs), data }));
}
