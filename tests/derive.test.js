// Tests for the number and date labels the slides show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseReply } from '../site/js/parse.js';
import { periodLabel, coveredDays, isEstimated, fmtBig, fmtUSD, fmtHour, fmtDuration, plural, midSentence, shareTitle } from '../site/js/derive.js';

const recap = name => parseReply(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')).recap;

test('big numbers read as words', () => {
  assert.equal(fmtBig(2140000000), '2.1 billion');
  assert.equal(fmtBig(312400000), '312 million');
  assert.equal(fmtBig(48200), '48,200');
  assert.equal(fmtBig(9_900_000_000_000), '9.9 trillion');   // the parser allows up to 1e13 tokens
});

test('cost is in US dollars, rounded', () => assert.equal(fmtUSD(4312.6), 'US$4,313'));

test('hours read naturally', () => {
  assert.equal(fmtHour(0), 'midnight');
  assert.equal(fmtHour(12), 'midday');
  assert.equal(fmtHour(23), '11 pm');
  assert.equal(fmtHour(9), '9 am');
});

test('durations', () => {
  assert.equal(fmtDuration(412), '6 h 52 min');
  assert.equal(fmtDuration(45), '45 min');
  assert.equal(fmtDuration(99_999), '1,666 h 39 min');
});

test('plural', () => assert.equal(plural(1, 'session', 'sessions'), '1 session'));

test('period label', () => {
  assert.equal(periodLabel(recap('claude-code.json')), '2026');
  assert.equal(periodLabel(recap('short-history.json')), 'since 12 November');
});

test('covered days', () => assert.equal(coveredDays(recap('short-history.json')), 22));

test('memory recaps are estimates', () => assert.equal(isEstimated(recap('claude-ai.json')), true));

test('a topic mid-sentence keeps its acronyms', () => {
  assert.equal(midSentence('AI tools and agents'), 'AI tools and agents');
  assert.equal(midSentence('Web design for small biz'), 'web design for small biz');
  assert.equal(midSentence('iOS apps'), 'iOS apps');
  assert.equal(midSentence('A'), 'a');
  assert.equal(midSentence(''), '');
});

test('the share card names the year even when the data starts mid-year', () => {
  // 'since 12 November' read as 'My since 12 November with Claude'
  assert.equal(shareTitle(recap('short-history.json')), 'My 2026 with Claude');
  assert.equal(shareTitle(recap('claude-code.json')), 'My 2026 with Claude');
});
