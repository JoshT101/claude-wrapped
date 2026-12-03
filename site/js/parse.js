// parseReply turns whatever the person pasted (Claude's reply, maybe with prose,
// code fences or a script's output around it) into one clean recap object.
// Nothing here trusts the input: every number is range-checked and every string trimmed.

const NO_RECAP = "That doesn't look like a recap. Paste Claude's whole reply.";

const SCHEMA_KEYS = ['version', 'ai', 'surface', 'source', 'from', 'to', 'messages', 'sessions',
  'activeDays', 'longestStreakDays', 'peakHour', 'hourCounts', 'days', 'models', 'tokens',
  'apiCostUSD', 'longestSession', 'topTopics', 'personality', 'signatureLine'];
const SOURCES = ['local-records', 'chat-history', 'memory', 'guess'];
const SURFACES = ['claude-code', 'claude-ai'];

// Older browsers (Firefox before 125) have no Intl.Segmenter; trim() and firstWords() fall back without it.
const graphemeSeg = Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
const wordSeg = Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'word' }) : null;

export function parseReply(text) {
  const candidates = findObjects(String(text ?? ''));
  const withKeys = candidates.filter(o => SCHEMA_KEYS.some(k => k in o));
  if (!withKeys.length) return { ok: false, error: NO_RECAP };
  const warnings = [];
  // the fullest object wins (the last of equals), so a short example Claude adds after the real one is ignored
  const score = o => SCHEMA_KEYS.filter(k => k in o).length;
  const best = withKeys.reduce((a, b) => (score(b) >= score(a) ? b : a));
  const recap = normalise(best, warnings);
  return { ok: true, recap, warnings };
}

// Every outermost {...} that parses as a JSON object, in order.
// A balanced block that doesn't parse (like the prompt's own template) is skipped whole,
// so objects nested inside it are never mistaken for a recap. A '{' that never closes
// is skipped one character at a time, so a stray brace in prose can't swallow the real object.
function findObjects(text) {
  const found = [];
  let i = text.indexOf('{');
  while (i !== -1) {
    const end = matchBrace(text, i);
    if (end === -1) { i = text.indexOf('{', i + 1); continue; }
    const obj = tryParse(text.slice(i, end + 1));
    if (obj) found.push(obj);
    i = text.indexOf('{', end + 1);
  }
  return found;
}

// Index of the '}' that closes the '{' at start, ignoring braces inside JSON strings.
function matchBrace(text, start) {
  let depth = 0, inString = false;
  for (let j = start; j < text.length; j++) {
    const c = text[j];
    if (inString) {
      if (c === '\\') j++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return j;
  }
  return -1;
}

function tryParse(s) {
  for (const attempt of [s, s.replace(/,(\s*[}\]])/g, '$1')]) {
    try {
      const v = JSON.parse(attempt);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch { /* try the next form */ }
  }
  return null;
}

function normalise(raw, warnings) {
  const num = (key, value, min, max, int = true) => {
    if (value === null || value === undefined) return null;
    let n = typeof value === 'string' ? Number(value.replace(/[,\s]/g, '')) : value;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) {
      warnings.push(`${key} was out of range, so it was left out`);
      return null;
    }
    return int ? Math.round(n) : n;
  };

  const source = SOURCES.includes(raw.source) ? raw.source : 'guess';
  const surface = SURFACES.includes(raw.surface) ? raw.surface
    : source === 'local-records' ? 'claude-code' : 'claude-ai';

  let from = validDate(raw.from), to = validDate(raw.to);
  if ((raw.from != null && !from) || (raw.to != null && !to) || (from && to && from > to)) {
    if (raw.from != null || raw.to != null) warnings.push('from and to were not valid dates, so they were left out');
    from = to = null;
  }

  const recap = {
    version: 1,
    ai: trim(cleanText(raw.ai), 24) || 'Claude',
    surface, source, from, to,
    messages: num('messages', raw.messages, 0, 10_000_000),
    sessions: num('sessions', raw.sessions, 0, 1_000_000),
    activeDays: num('activeDays', raw.activeDays, 0, 366),
    longestStreakDays: num('longestStreakDays', raw.longestStreakDays, 0, 366),
    peakHour: num('peakHour', raw.peakHour, 0, 23),
    hourCounts: null,
    days: null,
    models: [],
    tokens: num('tokens', raw.tokens, 0, 1e13),
    apiCostUSD: num('apiCostUSD', raw.apiCostUSD, 0, 1e7, false),
    longestSession: {
      minutes: num('longestSession.minutes', raw.longestSession?.minutes, 0, 100_000),
      messages: num('longestSession.messages', raw.longestSession?.messages, 0, 10_000_000),
    },
    topTopics: [],
    personality: {
      title: firstWords(cleanText(raw.personality?.title), 4),
      why: trim(cleanText(raw.personality?.why), 90),
    },
    signatureLine: trim(cleanText(raw.signatureLine), 60),
  };

  if (recap.longestStreakDays !== null && recap.activeDays !== null && recap.longestStreakDays > recap.activeDays) {
    warnings.push('longestStreakDays was longer than activeDays, so it was left out');
    recap.longestStreakDays = null;
  }

  if (raw.hourCounts != null) {
    const h = raw.hourCounts;
    if (Array.isArray(h) && h.length === 24 && h.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)) recap.hourCounts = h.map(Math.round);
    else warnings.push('hourCounts was not 24 numbers, so it was left out');
  }

  if (raw.days != null) {
    const span = from && to ? daySpan(from, to) : null;
    if (typeof raw.days === 'string' && /^[0-9]+$/.test(raw.days) && raw.days.length === span) recap.days = raw.days;
    else warnings.push("days didn't match the from and to dates, so it was left out");
  }

  if (Array.isArray(raw.models)) {
    recap.models = raw.models
      .map(m => ({ name: trim(cleanText(m?.name), 24), share: typeof m?.share === 'number' && m.share >= 0 && m.share <= 1 ? m.share : null }))
      .filter(m => m.name && m.share !== null)
      .sort((a, b) => b.share - a.share)
      .slice(0, 3);
  }

  if (Array.isArray(raw.topTopics)) {
    recap.topTopics = raw.topTopics
      .map(t => ({ topic: trim(cleanText(t?.topic), 30), typicalAsk: trim(cleanText(t?.typicalAsk), 60) }))
      .filter(t => t.topic)
      .slice(0, 3);
  }

  return recap;
}

// One line of plain text: non-strings become '', runs of whitespace become one space.
function cleanText(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

// Keep s under `limit` characters (counted as graphemes, so emoji never split), ending in '…' if cut.
function trim(s, limit) {
  const parts = graphemeSeg ? [...graphemeSeg.segment(s)].map(p => p.segment) : Array.from(s);
  if (parts.length < limit) return s;
  return parts.slice(0, limit - 2).join('').trimEnd() + '…';
}

// The first n words of s, cut cleanly after the nth word.
function firstWords(s, n) {
  if (!wordSeg) return s.split(' ').slice(0, n).join(' ').replace(/[\s\p{P}]+$/u, '');
  let count = 0;
  for (const seg of wordSeg.segment(s)) {
    if (seg.isWordLike && ++count > n) return s.slice(0, seg.index).replace(/[\s\p{P}]+$/u, '');
  }
  return s;
}

function validDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

// Days from `from` to `to`, counting both ends.
function daySpan(from, to) {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000) + 1;
}
