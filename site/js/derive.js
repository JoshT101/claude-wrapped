// Small labels the slides need: the period, plain-English numbers, hours and durations.
import { YEAR } from './config.js';

const count = new Intl.NumberFormat('en-AU');
const oneDecimal = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 });
const dayMonth = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'long', timeZone: 'UTC' });

// '2026' for a (nearly) full year, otherwise 'since 12 November' so we never imply a whole year.
export function periodLabel(recap) {
  if (!recap.from || recap.from <= `${YEAR}-02-01`) return String(YEAR);
  return 'since ' + dayMonth.format(new Date(recap.from + 'T00:00:00Z'));
}

// How many days the data covers, both ends counted.
export function coveredDays(recap) {
  if (!recap.from || !recap.to) return null;
  return Math.round((Date.parse(recap.to) - Date.parse(recap.from)) / 86_400_000) + 1;
}

// Numbers Claude remembered or found in chats are estimates, not counts.
export const isEstimated = recap => recap.source === 'memory' || recap.source === 'chat-history';

export const fmtCount = n => count.format(n);

// 9.9 trillion, 2.1 billion, 312 million, 4.5 million, 48,200
export function fmtBig(n) {
  for (const [size, word] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']]) {
    if (n >= size) {
      const v = n / size;
      return (v >= 100 ? count.format(Math.round(v)) : oneDecimal.format(v)) + ' ' + word;
    }
  }
  return count.format(n);
}

export const fmtUSD = n => 'US$' + count.format(Math.round(n));

export function fmtHour(h) {
  if (h === 0) return 'midnight';
  if (h === 12) return 'midday';
  return h < 12 ? `${h} am` : `${h - 12} pm`;
}

export function fmtDuration(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${count.format(h)} h ${m} min` : `${count.format(h)} h`;
}

export const plural = (n, one, many) => `${count.format(n)} ${n === 1 ? one : many}`;

// A topic placed mid-sentence ('Mostly web design'): lowercase its first letter,
// unless the first word is an acronym or brand like 'AI' or 'iOS', which keeps its capitals.
export function midSentence(topic) {
  const first = topic.split(' ')[0];
  return /[A-Z]/.test(first.slice(1)) ? topic : topic.charAt(0).toLowerCase() + topic.slice(1);
}

// Share card heading. Always the year: the intro already says when the data starts.
export const shareTitle = recap => `My ${YEAR} with ${recap.ai}`;
