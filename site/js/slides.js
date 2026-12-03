// Which slides a recap gets, in order, with the look, palette and data each one draws.
import { coveredDays, isEstimated, periodLabel } from './derive.js';

export const SLIDE_SECONDS = 5;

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

  // [id, look, palette, shown?, data]
  const table = [
    ['intro', 'Heat flood', 'violet', true, { ai: recap.ai, period: periodLabel(recap) }],
    ['volume', 'Heat burst', 'violet', recap.messages !== null && counted,
      { messages: recap.messages, sessions: recap.sessions, activeDays: recap.activeDays, estimated: isEstimated(recap) }],
    ['rhythm', 'Heat field', 'coral', recap.hourCounts !== null || (recap.peakHour !== null && counted),
      { hourCounts: recap.hourCounts, peakHour: recap.peakHour }],
    ['streak', 'Heat edge', 'lime', recap.days !== null && days >= 60 && recap.longestStreakDays !== null,
      { days: recap.days, from: recap.from, longestStreakDays: recap.longestStreakDays }],
    ['models', 'Heat rings', 'violet', recap.models.length >= 1, { models: recap.models }],
    ['tokens', 'Heat burst', 'coral', recap.tokens !== null, { tokens: recap.tokens, cost }],
    ['longest', 'Heat rings', 'lime', recap.longestSession.minutes >= 10, { ...recap.longestSession }],
    ['topics', 'Heat globe', 'violet', recap.topTopics.length >= 1, { topics: recap.topTopics }],
    ['award', 'Heat edge', 'coral', recap.personality.title !== '',
      { title: recap.personality.title, why: recap.personality.why, signatureLine: recap.signatureLine }],
    ['share', 'Heat edge', 'violet', true, { recap, cost }],
  ];

  return table
    .filter(([id, , , shown]) => shown && (id === 'intro' || id === 'share' || !hidden.has(id)))
    .map(([id, look, palette, , data]) => ({ id, look, palette, data }));
}
