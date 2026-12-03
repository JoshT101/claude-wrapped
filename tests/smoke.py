"""Browser smoke checks, run in installed Chrome (Chromium has no H.264 or AAC).
Usage: python tests/smoke.py [check ...]   (every check when none are named)
Set RECAP_BASE to test a deployed copy instead of the local server.
Every check fails on any console error, CSP violation or request to another origin."""
import json
import os
import pathlib
import sys
import threading
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import serve  # noqa: E402

FIXTURES = pathlib.Path(__file__).resolve().parent / 'fixtures'
BASE = os.environ.get('RECAP_BASE', f'http://127.0.0.1:{serve.PORT}').rstrip('/')
CHECKS = {}


def check(fn):
    """Register a check by its function name."""
    CHECKS[fn.__name__] = fn
    return fn


def open_page(page, fixture=None, ua=None):
    """Load the site, optionally pretending to be another browser or starting from a fixture recap."""
    if ua:
        page.add_init_script(f"Object.defineProperty(navigator, 'userAgent', {{ get: () => {json.dumps(ua)} }});")
    if fixture:
        recap = (FIXTURES / f'{fixture}.json').read_text(encoding='utf-8')
        page.add_init_script(f'window.__RECAP_TEST__ = {{ recap: {recap} }};')
    page.goto(BASE + '/')
    if fixture:
        page.wait_for_function('() => window.__recap && window.__recap.ready', timeout=15000)


# ---------- checks ----------

@check
def shell_loads_clean(page):
    open_page(page)
    # fonts load on first use, so ask for both faces; this proves the files load under the CSP
    faces = ['700 40px Archivo', '800 40px "Mona Sans Wide"', '800 40px "Mona Sans Wide Figures"', '500 40px "Mona Sans"', '700 40px "Mona Sans"', '400 40px Geist']
    page.evaluate(f"Promise.all({json.dumps(faces)}.map(f => document.fonts.load(f)))")
    for f in faces:
        assert page.evaluate(f"document.fonts.check({json.dumps(f)})"), f'{f} did not load'
    assert page.evaluate("typeof window.BG.create === 'function'"), 'bg.js did not load'
    csp = page.evaluate("fetch('/').then(r => r.headers.get('content-security-policy'))") or ''
    assert "default-src 'self'" in csp and "connect-src 'self'" in csp, f'CSP header missing: {csp!r}'


PACK_DRAW = """async () => {
  const pack = window.BG_PACKS.find(p => p.id === 'heatmap');
  let first = BG.STUDIO_FROM;
  for (const p of window.BG_PACKS) { if (p === pack) break; first += p.frames.length; }
  const out = [];
  for (const [palName, palette] of Object.entries(pack.palettes)) {
    for (let i = 0; i < pack.frames.length; i++) {
      const c = document.createElement('canvas'); c.width = 270; c.height = 480;
      const bg = BG.create(c);
      const s = { mode: first + i, palette, animate: true, loop: 3600, grain: .35, angle: 0,
                  bloom: 0, fringe: 0, vig: 0, light: 0, grainSize: 1 };
      const start = performance.now();
      let drawn = false;
      while (!drawn && performance.now() - start < 3000) {
        drawn = bg.draw(s, 3 / 3600 * Math.PI * 2);
        if (!drawn) await new Promise(r => requestAnimationFrame(r));
      }
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.canvas.width = 270; ctx.canvas.height = 480; ctx.drawImage(c, 0, 0);
      const d = ctx.getImageData(0, 0, 270, 480).data;
      let sum = 0, sq = 0; const n = d.length / 4;
      for (let k = 0; k < d.length; k += 4) {
        const l = (.2126 * d[k] + .7152 * d[k + 1] + .0722 * d[k + 2]) / 255; sum += l; sq += l * l;
      }
      const mean = sum / n;
      out.push({ look: pack.names[i], palName, drawn, sd: Math.sqrt(sq / n - mean * mean) });
      bg.release();
    }
  }
  return out;
}"""


@check
def pack_draws_every_look(page):
    open_page(page)
    result = page.evaluate(PACK_DRAW)
    bad = [r for r in result if not r['drawn'] or r['sd'] <= 0.02]
    assert len(result) == 18 and not bad, f'flat or undrawn looks: {bad}'


FRAME_STATS = """async (t) => {
  // compares the frame with and without layers, inside the box that holds this slide's own layers
  const r = window.__recap.renderer, stage = r.canvas;
  const own = r.debugLayerState(t).filter(l => !l.chrome);
  const x0 = Math.max(0, Math.floor(Math.min(...own.map(l => l.rect[0])))), y0 = Math.max(0, Math.floor(Math.min(...own.map(l => l.rect[1]))));
  const x1 = Math.min(1080, Math.ceil(Math.max(...own.map(l => l.rect[0] + l.rect[2])))), y1 = Math.min(1920, Math.ceil(Math.max(...own.map(l => l.rect[1] + l.rect[3]))));
  const grab = () => {
    const small = document.createElement('canvas'); small.width = 270; small.height = 480;
    small.getContext('2d').drawImage(stage, 0, 0, 270, 480);
    const box = document.createElement('canvas'); box.width = x1 - x0; box.height = y1 - y0;
    box.getContext('2d').drawImage(stage, x0, y0, box.width, box.height, 0, 0, box.width, box.height);
    return [small.getContext('2d').getImageData(0, 0, 270, 480).data, box.getContext('2d').getImageData(0, 0, box.width, box.height).data];
  };
  r.showLayers = true; const drawn = r.render(t); const [small, withText] = grab();
  r.showLayers = false; r.render(t); const [, without] = grab(); r.showLayers = true;
  let lum = 0; for (let k = 0; k < small.length; k += 4) lum += (.2126 * small[k] + .7152 * small[k + 1] + .0722 * small[k + 2]) / 255;
  let changed = 0;
  for (let k = 0; k < withText.length; k += 4) {
    if (Math.max(Math.abs(withText[k] - without[k]), Math.abs(withText[k + 1] - without[k + 1]), Math.abs(withText[k + 2] - without[k + 2])) > 40) changed++;
  }
  return { drawn, mean: lum / (small.length / 4), changed: changed / (withText.length / 4) };
}"""


@check
def renders_every_slide(page):
    open_page(page, fixture='claude-code')
    n = page.evaluate('window.__recap.slides.length')
    assert n == 10, f'expected 10 slides, got {n}'
    bad = []
    for i in range(n):
        st = page.evaluate(FRAME_STATS, page.evaluate(f'window.__recap.renderer.still({i})'))
        if not st['drawn'] or not (0.03 < st['mean'] < 0.8) or st['changed'] < 0.01:
            bad.append((i, st))
    assert not bad, f'slides that did not render properly: {bad}'


@check
def blur_then_sharp(page):
    open_page(page, fixture='claude-code')
    first = page.evaluate('window.__recap.renderer.debugLayerState(5).filter(l => !l.chrome)[0]')
    early = page.evaluate(f"window.__recap.renderer.debugLayerState(5 + {first['at']} + .1).filter(l => !l.chrome)[0]")
    late = page.evaluate(f"window.__recap.renderer.debugLayerState(5 + {first['at']} + .6).filter(l => !l.chrome)[0]")
    assert early['lod'] > late['lod'] and early['alpha'] < late['alpha'], f'{early} vs {late}'


@check
def slides_run_their_own_length(page):
    open_page(page, fixture='claude-code')
    got = page.evaluate("""() => { const r = window.__recap.renderer, s = window.__recap.slides;
      return { duration: r.duration, sum: s.reduce((a, x) => a + x.secs, 0), award: r.secs(s.findIndex(x => x.id === 'award')) }; }""")
    assert got['duration'] == got['sum'] and got['award'] == 9, got


@check
def messages_count_up(page):
    open_page(page, fixture='claude-code')
    got = page.evaluate("""() => { const r = window.__recap.renderer, i = window.__recap.slides.findIndex(x => x.id === 'volume');
      const value = t => { r.render(t); return r.debugLayerState(t).find(l => l.value !== undefined).value; };
      // the sentence and the number must never be on screen together
      let both = null;
      for (let k = 0; k <= 60; k++) {
        const t = r.start(i) + 1 + k * .05, ls = r.debugLayerState(t);
        const said = ls.find(l => (l.text || '').includes('busy')), num = ls.find(l => /^[0-9,]+$/.test(l.text || ''));
        if (said && num && said.alpha > .05 && num.alpha > .05) { both = t - r.start(i); break; }
      }
      return { early: value(r.start(i) + 3.3), settled: value(r.still(i)), to: window.__recap.slides[i].data.messages, both }; }""")
    assert 0 < got['early'] < got['to'] and got['settled'] == got['to'], got
    assert got['both'] is None, f"sentence and number overlap {got['both']:.2f} s into the slide"


@check
def card_turns_over(page):
    open_page(page, fixture='claude-code')
    got = page.evaluate("""() => { const r = window.__recap.renderer, i = window.__recap.slides.findIndex(x => x.id === 'award');
      const seen = t => r.debugLayerState(t).filter(l => (l.role === 'front' || l.role === 'back') && l.alpha > .5).map(l => l.role);
      return { packed: seen(r.start(i) + 1), out: seen(r.start(i) + 4.6), turned: seen(r.still(i)) }; }""")
    assert 'back' not in got['out'] and 'front' in got['out'] and 'back' in got['turned'] and 'front' not in got['turned'], got


@check
def no_webgl2_says_so(page):
    # an old browser without WebGL 2 gets a plain message and a working Copy prompt, not a dead page
    page.add_init_script("""const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === 'webgl2' ? null : real.call(this, type, ...rest); };""")
    page.goto(BASE + '/')
    page.wait_for_timeout(1500)
    msg = page.evaluate("(() => { const m = document.getElementById('nogl'); return m && !m.hidden ? m.textContent : null; })()")
    assert msg and 'Chrome' in msg, msg
    page.click('#copy-prompt')
    assert page.evaluate("document.getElementById('to-paste').disabled"), 'Paste should be off when nothing can be drawn'


@check
def player_keys(page):
    # keyboard users can skip with the arrow keys and pause with Space
    open_page(page, fixture='claude-code')
    page.evaluate('window.__recap.player.play()')
    page.keyboard.press('ArrowRight'); page.keyboard.press('ArrowRight')
    assert page.evaluate('window.__recap.renderer.slideAt(window.__recap.player.t)') == 2
    page.keyboard.press('ArrowLeft')
    assert page.evaluate('window.__recap.renderer.slideAt(window.__recap.player.t)') == 1
    page.keyboard.press('Space')
    assert not page.evaluate('window.__recap.player.playing'), 'Space should pause'


@check
def worst_case_fits(page):
    open_page(page, fixture='worst-case')
    over = page.evaluate("""() => { const r = window.__recap.renderer, out = [];
      for (let i = 0; i < window.__recap.slides.length; i++)
        for (const l of r.debugLayerState(r.still(i))) if (l.drawW > l.maxW + .5) out.push([i, l.text, l.drawW, l.maxW]);
      return out; }""")
    assert not over, f'layers wider than allowed: {over}'


@check
def chatgpt_title(page):
    open_page(page, fixture='chatgpt')
    # the AI's name is in the intro line now; the top of every slide carries the jt. logo
    texts = page.evaluate('window.__recap.renderer.debugLayerState(3).map(l => l.text)')
    assert "Here's your 2026 with ChatGPT." in texts and 'jt.' in texts, texts


@check
def estimated_label(page):
    open_page(page, fixture='claude-ai')
    i = page.evaluate("window.__recap.slides.findIndex(s => s.id === 'volume')")
    texts = page.evaluate(f'window.__recap.renderer.debugLayerState(window.__recap.renderer.still({i})).map(l => l.text)')
    assert any(t.startswith('About') for t in texts) and 'Estimated by Claude' in texts, texts


@check
def player_taps(page):
    open_page(page, fixture='claude-code')
    page.evaluate('() => { window.__recap.player.seek(0); window.__recap.player.play(); }')
    box = page.locator('#stage').bounding_box()
    page.mouse.click(box['x'] + box['width'] * .8, box['y'] + box['height'] * .5)
    t = page.evaluate('() => window.__recap.player.t')
    assert 5 <= t < 5.5, f'next tap left t at {t}'
    page.mouse.click(box['x'] + box['width'] * .1, box['y'] + box['height'] * .5)
    t = page.evaluate('() => window.__recap.player.t')
    assert 0 <= t < .5, f'back tap left t at {t}'


@check
def hold_pauses(page):
    open_page(page, fixture='claude-code')
    page.evaluate('() => { window.__recap.player.seek(0); window.__recap.player.play(); }')
    box = page.locator('#stage').bounding_box()
    page.mouse.move(box['x'] + box['width'] * .5, box['y'] + box['height'] * .5)
    page.mouse.down()
    page.wait_for_timeout(400)
    t1 = page.evaluate('() => window.__recap.player.t')
    page.wait_for_timeout(300)
    t2 = page.evaluate('() => window.__recap.player.t')
    page.mouse.up()
    page.wait_for_timeout(300)
    t3 = page.evaluate('() => window.__recap.player.t')
    assert t1 == t2, f'still moving while held: {t1} then {t2}'
    assert t3 > t2, f'did not resume after release: {t3}'
    assert t3 < 5, f'a hold should never skip a slide: {t3}'


@check
def music_follows(page):
    open_page(page, fixture='claude-code')
    page.evaluate('() => { window.__recap.player.play(); window.__recap.player.seek(12); }')
    at = page.evaluate('() => window.__recap.player.music.time')
    assert abs(at - 12) < .1, f'music at {at}, expected 12'
    page.wait_for_timeout(1500)
    at, t = page.evaluate('() => [window.__recap.player.music.time, window.__recap.player.t]')
    assert abs(at - t) < .15, f'music at {at} but slides at {t}'


# iOS only starts sound inside a tap. Run the real flow in a browser with the normal autoplay rules
# and check the music is actually running once the recap plays.
CATCH_AUDIO = """
window.__ctxs = [];
const AC = window.AudioContext;
window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__ctxs.push(this); } };
"""

@check
def music_starts_from_taps(page):
    browser = page.context.browser.browser_type.launch(channel='chrome')   # no autoplay flag
    try:
        pg = browser.new_page()
        pg.add_init_script(CATCH_AUDIO)
        pg.goto(BASE + '/')
        pg.click('#to-paste')
        pg.fill('#reply', '```json\n' + (FIXTURES / 'claude-code.json').read_text(encoding='utf-8') + '\n```')
        pg.click('#make')
        pg.click('#play')
        pg.wait_for_selector('#player:not([hidden])')
        pg.wait_for_timeout(2500)
        state = pg.evaluate('() => window.__ctxs.map(c => [c.state, c.currentTime])')
        assert any(st == 'running' and ct > 1.5 for st, ct in state), f'no running audio: {state}'
    finally:
        browser.close()


# ---------- review fixes (03-12) ----------

def to_review(page):
    page.click('#to-paste')
    page.fill('#reply', '```json\n' + (FIXTURES / 'claude-code.json').read_text(encoding='utf-8') + '\n```')
    page.click('#make')
    page.wait_for_selector('#review:not([hidden])')


@check
def play_survives_no_sample(page):
    # flaky mobile data: the landing sample fails to load; Play must still work
    page.route('**/assets/sample.json', lambda r: r.fulfill(status=200, body='cut off mid-down'))
    page.goto(BASE + '/')
    to_review(page)
    page.click('#play')
    page.wait_for_selector('#player:not([hidden])', timeout=20000)


@check
def old_safari_draws(page):
    # Safari 15 has WebGL 2 but no canvas roundRect
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.add_init_script('delete CanvasRenderingContext2D.prototype.roundRect;')
    open_page(page, fixture='claude-code')
    assert not errs, errs


@check
def player_back_to_slides(page):
    page.goto(BASE + '/')
    to_review(page)
    page.click('#play')
    page.wait_for_selector('#player:not([hidden])')
    page.click('#player [data-to="review"]')
    page.wait_for_selector('#review:not([hidden])')
    assert page.locator('#slide-list .row').count() > 3


@check
def cost_follows_tokens(page):
    page.goto(BASE + '/')
    to_review(page)
    page.click('#slide-list .row:has-text("Tokens") .sw')
    cost = page.locator('#slide-list .row:has-text("API cost") .sw')
    assert not cost.is_checked() and cost.is_disabled(), 'API cost still on with tokens off'


GL_LIT = """() => {
  const s = document.getElementById('stage'), c = document.createElement('canvas');
  c.width = 108; c.height = 192; const x = c.getContext('2d'); x.drawImage(s, 0, 0, 108, 192);
  const d = x.getImageData(0, 0, 108, 192).data; let max = 0;
  for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i] + d[i + 1] + d[i + 2]);
  return max;
}"""

@check
def gl_context_restores(page):
    # phones can drop the GPU state when the app goes to the background
    open_page(page, fixture='claude-code')
    page.evaluate('() => window.__recap.player.play()')
    page.wait_for_timeout(1500)
    page.evaluate("() => { window.__lose = document.getElementById('stage').getContext('webgl2').getExtension('WEBGL_lose_context'); window.__lose.loseContext(); }")
    page.wait_for_timeout(300)
    page.evaluate('() => window.__lose.restoreContext()')
    page.wait_for_timeout(2500)
    lit = page.evaluate(GL_LIT)
    assert lit > 300, f'stage still blank after restore (brightest {lit})'


@check
def copy_failure_is_honest(page):
    page.add_init_script("Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } });")
    page.goto(BASE + '/')
    page.click('#copy-prompt')
    page.wait_for_timeout(300)
    assert 'copied' not in (page.get_attribute('#copy-prompt', 'class') or ''), 'said Copied when it was not'
    box = page.locator('#prompt-fallback')
    assert box.is_visible() and 'Claude' in box.input_value(), 'no way to copy the prompt by hand'


@check
def copied_tag_clear(page):
    """The 'Copied' tag must not land on any text, on the narrowest phones too."""
    for width in (360, 390, 1280):
        page.set_viewport_size({'width': width, 'height': 800})
        page.goto(BASE + '/')
        page.click('#copy-prompt')
        page.wait_for_timeout(450)
        hits = page.evaluate("""() => {
          const t = document.querySelector('#copy-prompt .tag').getBoundingClientRect();
          return [...document.querySelectorAll('#landing h1, #landing p, #landing .jt')].filter(el => {
            const r = el.getBoundingClientRect();
            return r.width && !(r.right <= t.left || r.left >= t.right || r.bottom <= t.top || r.top >= t.bottom);
          }).map(el => el.className || el.tagName);
        }""")
        assert not hits, f'at {width}px the Copied tag covers {hits}'


@check
def label_rolls_a_full_line(page):
    """On hover a roll button's label moves by exactly one line, so one clean copy shows, not two halves."""
    page.goto(BASE + '/')
    page.hover('#copy-prompt')
    page.wait_for_timeout(1200)
    lab, moved = page.evaluate("""() => {
      const l = document.querySelector('#copy-prompt .lab'), sp = l.querySelector('span');
      return [l.getBoundingClientRect().height, -new DOMMatrix(getComputedStyle(sp).transform).m42];
    }""")
    assert abs(moved - lab) < .5, f'label moved {moved:.2f}px, a line is {lab:.2f}px'


@check
def pinch_does_not_stick_pause(page):
    """Two fingers on the story (a pinch the browser takes over) must not leave it paused."""
    open_page(page, fixture='claude-code')
    page.evaluate("""() => {
      const c = window.__recap.renderer.canvas, at = (type, id, primary) => c.dispatchEvent(new PointerEvent(type,
        { pointerId: id, isPrimary: primary, pointerType: 'touch', clientX: 50, clientY: 50, bubbles: true }));
      window.__recap.player.play();
      at('pointerdown', 1, true); at('pointerdown', 2, false);
      at('pointercancel', 1, true); at('pointercancel', 2, false);
    }""")
    page.wait_for_timeout(500)
    a = page.evaluate('window.__recap.player.t')
    page.wait_for_timeout(600)
    b = page.evaluate('window.__recap.player.t')
    assert b - a > .4, f'story stuck paused after a pinch (t {a:.2f} then {b:.2f})'


@check
def phone_tap_targets(page):
    """Every control on the paste and review screens and in the footer answers a 44 x 44 px finger."""
    page.set_viewport_size({'width': 390, 'height': 844})
    open_page(page)
    page.get_by_role('button', name='Paste the reply').click()
    page.get_by_label("Claude's reply").fill((FIXTURES / 'reply-with-prose.txt').read_text(encoding='utf-8'))
    page.get_by_role('button', name='Make my recap').click()
    page.wait_for_timeout(500)
    small = page.evaluate("""() => [...document.querySelectorAll('#review .back, footer a')].filter(e => e.offsetParent).filter(e => {
      e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return [[-21, 0], [21, 0], [0, -21], [0, 21]].some(([dx, dy]) => {
        const hit = document.elementFromPoint(cx + dx, cy + dy);
        return !hit || !e.contains(hit) && hit !== e;
      });
    }).map(e => e.textContent.trim())""")
    assert not small, f'under 44 px to a finger: {small}'


@check
def phone_baseline(page):
    """No grey tap flash anywhere, no pull-to-refresh wiping a recap, no selectable button labels."""
    open_page(page)
    got = page.evaluate("""() => {
      const h = getComputedStyle(document.documentElement), b = getComputedStyle(document.querySelector('.back'));
      return { flash: h.webkitTapHighlightColor, pull: h.overscrollBehaviorY, select: b.userSelect || b.webkitUserSelect, touch: b.touchAction };
    }""")
    assert got['flash'] == 'rgba(0, 0, 0, 0)', got
    assert got['pull'] == 'none', got
    assert got['select'] == 'none', got
    assert got['touch'] == 'manipulation', got


# reads an exported MP4 back with Mediabunny and reports what's inside
EXPORT_JS = """async (hide) => {
  const { exportVideo } = await import('/js/export.js');
  const mb = await import('/vendor/mediabunny.min.mjs');
  const r = window.__recap, t0 = performance.now();
  const out = await exportVideo(r.renderer, r.music ? r.music.buffer : null, (f) => {
    if (hide && f === 100) {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      setTimeout(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
      }, 500);
    }
  });
  const ms = performance.now() - t0;
  const input = new mb.Input({ source: new mb.BlobSource(out.blob), formats: mb.ALL_FORMATS });
  const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
  const stats = await v.computePacketStats();
  const keys = [];
  for await (const pk of new mb.EncodedPacketSink(v).packets()) if (pk.type === 'key') keys.push(Math.round(pk.timestamp * 30));
  const starts = Array.from({ length: r.renderer.count }, (_, i) => Math.round(r.renderer.start(i) * 30));
  return { ms, hasAudio: out.hasAudio, duration: await input.computeDuration(), keys, starts,
    video: { codec: v.codec, w: v.displayWidth, h: v.displayHeight, packets: stats.packetCount },
    audio: a ? a.codec : null, tracks: (await input.getTracks()).length };
}"""


@check
def exports_mp4(page):
    open_page(page, fixture='claude-code')
    info = page.evaluate(EXPORT_JS, False)
    print(f'  export took {info["ms"] / 1000:.1f} s')
    # 58 s: eight slides of 5 or 6 s, the count-up at 7 s and the card pack at 9 s
    assert info['video'] == {'codec': 'avc', 'w': 1080, 'h': 1920, 'packets': 1740}, info
    assert abs(info['duration'] - 58) <= .05, info
    assert info['audio'] == 'aac' and info['hasAudio'] and info['tracks'] == 2, info
    # keyframes only where slides change, so the small sharpness jump at each one hides in the blur
    assert info['keys'] == info['starts'], f"keyframes at {info['keys']}, slides start at {info['starts']}"


@check
def export_survives_hidden(page):
    open_page(page, fixture='claude-code')
    info = page.evaluate(EXPORT_JS, True)
    assert abs(info['duration'] - 58) <= .05, info
    assert info['video']['packets'] == 1740, info


@check
def exports_pngs(page):
    open_page(page, fixture='claude-code')
    sizes = page.evaluate("""async () => {
      const { exportPngs } = await import('/js/export.js');
      const blobs = await exportPngs(window.__recap.renderer);
      return Promise.all(blobs.map(async b => {
        const im = await createImageBitmap(b);
        return [b.type, im.width, im.height];
      }));
    }""")
    assert len(sizes) == 10, sizes
    assert all(s == ['image/png', 1080, 1920] for s in sizes), sizes


# ---------- screens (real flow, no test hook) ----------

IG_UA = ('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) '
         'Mobile/15E148 Instagram 357.0.0.25.101 (iPhone16,2; iOS 18_1; en_AU; en-AU; scale=3.00; 1290x2796; 654321)')
CHROME_UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) '
             'Chrome/131.0.0.0 Safari/537.36')


def paste_and_review(page, text):
    """From the landing screen, paste a reply and land on the review screen."""
    page.get_by_role('button', name='Paste the reply').click()
    page.get_by_label("Claude's reply").fill(text)
    page.get_by_role('button', name='Make my recap').click()


@check
def full_flow(page):
    open_page(page)
    page.get_by_role('button', name='Copy prompt').click()
    got = page.evaluate("async () => [await navigator.clipboard.readText(), (await import('/js/prompt.js')).PROMPT]")
    # Windows hands the clipboard back with CRLF line endings; the text is otherwise identical
    assert got[0].replace('\r\n', '\n') == got[1], f'clipboard holds {len(got[0])} chars, prompt is {len(got[1])}: {got[0][:80]!r}'
    paste_and_review(page, (FIXTURES / 'reply-with-prose.txt').read_text(encoding='utf-8'))
    page.get_by_role('switch', name='Show Tokens').click()
    page.get_by_role('button', name='Play my recap').click()
    page.wait_for_function('() => document.querySelectorAll("#progress span").length === 9', timeout=15000)
    assert page.locator('#player').is_visible()


@check
def in_app_banner(page):
    open_page(page, ua=IG_UA)
    assert page.locator('#inapp').is_visible(), 'banner hidden in Instagram'
    page.context.clear_cookies()
    other = page.context.new_page()
    open_page(other, ua=CHROME_UA)
    assert not other.locator('#inapp').is_visible(), 'banner shown in desktop Chrome'
    other.close()


@check
def bad_paste(page):
    open_page(page)
    paste_and_review(page, 'hello')
    err = page.locator('#paste-error').inner_text().strip()
    assert err == "That doesn't look like a recap. Paste Claude's whole reply.", err
    body = page.locator('body').inner_text()
    assert 'Error' not in body and ' at ' not in err, body[:300]
    assert page.locator('#paste').is_visible()


@check
def no_innerhtml(page):
    evil = '<img src=x onerror=alert(1)>'
    recap = json.loads((FIXTURES / 'claude-code.json').read_text(encoding='utf-8'))
    recap['topTopics'][0]['topic'] = evil
    open_page(page)
    paste_and_review(page, json.dumps(recap))
    page.locator('#review').wait_for(state='visible')
    assert page.evaluate('() => document.querySelectorAll("img").length') == 0
    assert evil in page.locator('#review').inner_text()


@check
def phone_fits(page):
    page.set_viewport_size({'width': 390, 'height': 844})
    open_page(page)
    wide = lambda: page.evaluate('() => document.documentElement.scrollWidth')
    seen = {'landing': wide()}
    page.get_by_role('button', name='Paste the reply').click()
    seen['paste'] = wide()
    page.get_by_label("Claude's reply").fill((FIXTURES / 'reply-with-prose.txt').read_text(encoding='utf-8'))
    page.get_by_role('button', name='Make my recap').click()
    seen['review'] = wide()
    page.get_by_role('button', name='Play my recap').click()
    page.locator('#player').wait_for(state='visible')
    seen['player'] = wide()
    page.get_by_role('button', name='Save', exact=True).click()
    page.locator('#save').wait_for(state='visible')
    seen['save'] = wide()
    assert all(w == 390 for w in seen.values()), seen


# ---------- runner ----------

def run(names):
    server = None
    if 'RECAP_BASE' not in os.environ:
        server = serve.make_server()
        threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = '{0.scheme}://{0.netloc}'.format(urlparse(BASE))
    failed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', args=['--autoplay-policy=no-user-gesture-required'])
        for name in names:
            ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)
            ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=origin)
            page = ctx.new_page()
            problems = []
            page.on('console', lambda m: m.type == 'error' and problems.append('console: ' + m.text))
            page.on('pageerror', lambda e: problems.append('page error: ' + str(e)))
            page.on('request', lambda r: not r.url.startswith((origin, 'data:', 'blob:'))
                    and problems.append('off-origin request: ' + r.url))
            try:
                CHECKS[name](page)
                if problems:
                    raise AssertionError('; '.join(problems[:5]))
                print(f'PASS {name}')
            except Exception as e:  # report every failure and keep going
                failed += 1
                print(f'FAIL {name}: {str(e)[:600]}')
            ctx.close()
        browser.close()
    if server:
        server.shutdown()
    print(f'{len(names) - failed}/{len(names)} passed')
    return failed


if __name__ == '__main__':
    wanted = sys.argv[1:] or list(CHECKS)
    unknown = [n for n in wanted if n not in CHECKS]
    if unknown:
        sys.exit(f'unknown checks: {unknown}')
    sys.exit(1 if run(wanted) else 0)
