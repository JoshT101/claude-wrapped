// Tests for parseReply: turning whatever the person pastes into one clean recap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseReply } from '../site/js/parse.js';

const fixture = name => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const graphemes = s => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length;

test('parses a clean reply', () => {
  const r = parseReply(fixture('claude-code.json'));
  assert.equal(r.ok, true);
  assert.equal(r.recap.messages, 48120);
  assert.equal(r.recap.days.length, 335);
  assert.equal(r.recap.models.length, 3);
});

test('finds JSON inside prose and fences', () => {
  const r = parseReply(fixture('reply-with-prose.txt'));
  assert.equal(r.ok, true);
  assert.equal(r.recap.messages, 48120);
});

test('takes the last schema object when there are several', () => {
  const r = parseReply(fixture('reply-two-objects.txt'));
  assert.equal(r.ok, true);
  assert.equal(r.recap.messages, 48120);
});

test('tolerates trailing commas', () => {
  const r = parseReply('{"version":1,"messages":3,}');
  assert.equal(r.ok, true);
  assert.equal(r.recap.messages, 3);
});

test('rejects text with no recap', () => {
  const r = parseReply('hello');
  assert.equal(r.ok, false);
  assert.equal(r.error, "That doesn't look like a recap. Paste Claude's whole reply.");
});

test('clamps and trims', () => {
  const { recap } = parseReply(fixture('worst-case.json'));
  assert.equal(recap.topTopics.length, 3);
  assert.equal(recap.topTopics[0].topic, 'Antidisestablishmentarianisms');
  assert.equal(recap.models.length, 3);
  for (const t of recap.topTopics) {
    assert.ok(graphemes(t.topic) < 30, t.topic);
    assert.ok(graphemes(t.typicalAsk) < 60, t.typicalAsk);
  }
  assert.equal(recap.personality.title, 'The Relentless Late Night');
  assert.ok(graphemes(recap.personality.why) < 90);
  assert.ok(graphemes(recap.signatureLine) < 60);
  // every string that was too long ends in an ellipsis and never ends on half an emoji
  const trimmed = [recap.topTopics[1].topic, recap.topTopics[0].typicalAsk, recap.topTopics[2].typicalAsk, recap.personality.why, recap.signatureLine];
  for (const s of trimmed) {
    assert.ok(s.endsWith('…'), s);
    assert.equal(/[\uD800-\uDBFF]$/.test(s.slice(0, -1)), false, s);
  }
});

test('nulls impossible numbers', () => {
  const bad = JSON.parse(fixture('claude-code.json'));
  Object.assign(bad, { peakHour: 24, messages: -5, longestStreakDays: 300, days: '123', hourCounts: Array(23).fill(1) });
  const r = parseReply(JSON.stringify(bad));
  assert.equal(r.ok, true);
  for (const k of ['peakHour', 'messages', 'longestStreakDays', 'days', 'hourCounts']) assert.equal(r.recap[k], null, k);
  assert.ok(r.warnings.length >= 5, r.warnings.join('; '));
});

test('unknown source becomes guess', () => {
  const r = parseReply('{"source":"vibes","messages":10}');
  assert.equal(r.recap.source, 'guess');
});

test('accepts other AIs', () => {
  const r = parseReply(fixture('chatgpt.json'));
  assert.equal(r.ok, true);
  assert.equal(r.recap.ai, 'ChatGPT');
});

test('caps the AI and model names so they fit the card', () => {
  const base = JSON.parse(fixture('claude-code.json'));
  const long = 'claude-opus-4-5-20251101 via Amazon Bedrock in us-east-1';
  const r = parseReply(JSON.stringify({ ...base, ai: long, models: [{ name: long, share: .9 }] }));
  assert.ok([...r.recap.ai].length <= 24, r.recap.ai);
  assert.ok([...r.recap.models[0].name].length <= 24, r.recap.models[0].name);
});

test('a short example after the real recap does not replace it', () => {
  const reply = '```json\n' + fixture('claude-code.json') + '\n```\nFor example, a lighter year might look like {"messages": 1200}.';
  const r = parseReply(reply);
  assert.equal(r.recap.messages, 48120);
});

test('still parses in browsers without Intl.Segmenter', async () => {
  const saved = Intl.Segmenter;
  delete Intl.Segmenter;
  try {
    const { parseReply: parseOld } = await import('../site/js/parse.js?no-segmenter');
    const r = parseOld(fixture('claude-code.json'));
    assert.equal(r.ok, true);
    assert.equal(r.recap.messages, 48120);
    assert.ok(r.recap.personality.title.length > 0);
  } finally {
    Intl.Segmenter = saved;
  }
});
