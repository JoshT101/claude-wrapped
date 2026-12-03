// Tests for which slides a recap gets, in what order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseReply } from '../site/js/parse.js';
import { planSlides, timeline } from '../site/js/slides.js';

const recap = name => parseReply(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')).recap;
const ids = (r, hidden = new Set()) => planSlides(r, hidden).map(s => s.id);

test('a full Claude Code recap gets all ten slides in order', () => {
  assert.deepEqual(ids(recap('claude-code.json')),
    ['intro', 'volume', 'rhythm', 'streak', 'models', 'tokens', 'longest', 'topics', 'award', 'share']);
});

test('a claude.ai recap gets the slides it has data for', () => {
  assert.deepEqual(ids(recap('claude-ai.json')), ['intro', 'volume', 'topics', 'award', 'share']);
});

test('a guess skips every number slide', () => {
  assert.deepEqual(ids(recap('guess.json')), ['intro', 'topics', 'award', 'share']);
});

test('an empty recap still gets intro and share', () => {
  assert.deepEqual(ids(parseReply('{"version":1}').recap), ['intro', 'share']);
});

test('a short history has no streak slide', () => {
  assert.equal(ids(recap('short-history.json')).includes('streak'), false);
});

test('hidden slides are skipped, except intro and share', () => {
  const got = ids(recap('claude-code.json'), new Set(['tokens', 'intro']));
  assert.equal(got.includes('tokens'), false);
  assert.equal(got[0], 'intro');
});

test('hiding cost keeps the tokens slide without the cost', () => {
  const tokens = planSlides(recap('claude-code.json'), new Set(['cost'])).find(s => s.id === 'tokens');
  assert.equal(tokens.data.cost, null);
});

test('a zero cost is not shown', () => {
  const r = recap('claude-code.json');
  r.apiCostUSD = 0;
  assert.equal(planSlides(r, new Set()).find(s => s.id === 'tokens').data.cost, null);
});

test('slides run for different lengths: the count-up and the card pack get longer', () => {
  const secs = Object.fromEntries(planSlides(recap('claude-code.json')).map(s => [s.id, s.secs]));
  assert.equal(secs.intro, 5);
  assert.equal(secs.volume, 7);
  assert.equal(secs.award, 9);
});

test('a personality with no signature line skips the card flip and runs shorter', () => {
  const r = recap('claude-code.json');
  r.signatureLine = '';
  assert.equal(planSlides(r).find(s => s.id === 'award').secs, 7);
});

test('every slide has a soft edge mask and a settled frame inside it', () => {
  for (const s of planSlides(recap('claude-code.json'))) {
    assert.ok(['m-tb', 'm-low', 'm-high'].includes(s.mask), s.id);
    assert.ok(s.still > 0 && s.still < s.secs, s.id);
  }
});

test('no slide uses the globe', () => {
  assert.equal(planSlides(recap('claude-code.json')).some(s => s.look === 'Heat globe'), false);
});

test('timeline gives each slide its start and the total length', () => {
  assert.deepEqual(timeline([{ secs: 5 }, { secs: 7 }, { secs: 9 }]), { starts: [0, 5, 12], total: 21 });
});
