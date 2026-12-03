// Tests for the prompt people paste into Claude.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PROMPT } from '../site/js/prompt.js';
import { parseReply } from '../site/js/parse.js';

const KEYS = ['version', 'ai', 'surface', 'source', 'from', 'to', 'messages', 'sessions', 'activeDays',
  'longestStreakDays', 'peakHour', 'hourCounts', 'days', 'models', 'tokens', 'apiCostUSD',
  'longestSession', 'topTopics', 'personality', 'signatureLine'];

test('the prompt names the stats file, the config variable and the schema', () => {
  for (const s of ['stats-cache.json', 'CLAUDE_CONFIG_DIR', '"version": 1', 'Never invent numbers']) assert.ok(PROMPT.includes(s), s);
  for (const k of KEYS) assert.ok(PROMPT.includes(`"${k}"`), k);
});

test('the prompt has no em dashes', () => assert.equal(PROMPT.includes('—'), false));

test('the prompt template itself is never mistaken for a recap', () => {
  // people who copy the whole chat paste the prompt too; its template must not parse
  assert.equal(parseReply(PROMPT).ok, false);
});

const privateDir = new URL('./private/', import.meta.url);
const replies = fs.existsSync(privateDir) ? fs.readdirSync(privateDir).filter(f => f.endsWith('.txt')) : [];
test('real replies from Claude parse', { skip: replies.length === 0 && 'no private replies yet' }, () => {
  for (const f of replies) {
    const r = parseReply(fs.readFileSync(new URL(f, privateDir), 'utf8'));
    assert.equal(r.ok, true, f);
    assert.deepEqual(r.warnings, [], `${f}: ${r.warnings.join('; ')}`);
  }
});

test('a resumed session is measured by active time, not by first to last message', () => {
  // a real reply gave 24,878 minutes (17 days) for one session that was reopened day after day
  assert.ok(PROMPT.includes('leave out any gap over 30 minutes'));
});
