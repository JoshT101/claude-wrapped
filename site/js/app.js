// App entry. Screens are wired up in Task 9.
import { parseReply } from './parse.js';
import { planSlides } from './slides.js';
import { createRenderer } from './renderer.js';

const $ = id => document.getElementById(id);

// Smoke tests inject a recap before the page loads and skip straight to the player.
// Nothing a visitor does can set this.
async function startFromTest(raw) {
  const { recap } = parseReply(JSON.stringify(raw));
  const slides = planSlides(recap, new Set());
  for (const id of ['landing', 'paste', 'review', 'save']) $(id).hidden = true;
  $('player').hidden = false;
  const renderer = createRenderer($('stage'));
  await renderer.load(slides, recap);
  renderer.render(0);
  window.__recap = { renderer, recap, slides, ready: true };
}

if (window.__RECAP_TEST__) startFromTest(window.__RECAP_TEST__.recap);
