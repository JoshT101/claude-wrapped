import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inAppBrowser } from '../site/js/save.js';

const UA = {
  instagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone16,2; iOS 18_1; en_AU; en-AU; scale=3.00; 1290x2796; 654321)',
  x: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.70',
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
};

test('in-app browsers are spotted', () => {
  assert.equal(inAppBrowser(UA.instagram), true);
  assert.equal(inAppBrowser(UA.x), true);
});

test('real browsers are not', () => {
  assert.equal(inAppBrowser(UA.chrome), false);
  assert.equal(inAppBrowser(UA.safari), false);
});
