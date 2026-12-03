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
    page.evaluate("Promise.all([document.fonts.load('700 40px Archivo'), document.fonts.load('italic 700 40px \"Archivo Narrow\"')])")
    assert page.evaluate("document.fonts.check('700 40px Archivo')"), 'Archivo did not load'
    assert page.evaluate("document.fonts.check('italic 700 40px \"Archivo Narrow\"')"), 'Archivo Narrow did not load'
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
        st = page.evaluate(FRAME_STATS, i * 5 + 3.4)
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
def worst_case_fits(page):
    open_page(page, fixture='worst-case')
    over = page.evaluate("""() => { const r = window.__recap.renderer, out = [];
      for (let i = 0; i < window.__recap.slides.length; i++)
        for (const l of r.debugLayerState(i * 5 + 3.4)) if (l.drawW > l.maxW + .5) out.push([i, l.text, l.drawW, l.maxW]);
      return out; }""")
    assert not over, f'layers wider than allowed: {over}'


@check
def chatgpt_title(page):
    open_page(page, fixture='chatgpt')
    texts = page.evaluate('window.__recap.renderer.debugLayerState(1).filter(l => l.chrome).map(l => l.text)')
    assert '2026 with ChatGPT' in texts, texts


@check
def estimated_label(page):
    open_page(page, fixture='claude-ai')
    i = page.evaluate("window.__recap.slides.findIndex(s => s.id === 'volume')")
    texts = page.evaluate(f'window.__recap.renderer.debugLayerState({i} * 5 + 3.4).map(l => l.text)')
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
    at = page.evaluate('() => window.__recap.player.audio.currentTime')
    assert abs(at - 12) < .1, f'music at {at}, expected 12'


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
  return { ms, hasAudio: out.hasAudio, duration: await input.computeDuration(),
    video: { codec: v.codec, w: v.displayWidth, h: v.displayHeight, packets: stats.packetCount },
    audio: a ? a.codec : null, tracks: (await input.getTracks()).length };
}"""


@check
def exports_mp4(page):
    open_page(page, fixture='claude-code')
    info = page.evaluate(EXPORT_JS, False)
    print(f'  export took {info["ms"] / 1000:.1f} s')
    assert info['video'] == {'codec': 'avc', 'w': 1080, 'h': 1920, 'packets': 1500}, info
    assert abs(info['duration'] - 50) <= .05, info
    assert info['audio'] == 'aac' and info['hasAudio'] and info['tracks'] == 2, info


@check
def export_survives_hidden(page):
    open_page(page, fixture='claude-code')
    info = page.evaluate(EXPORT_JS, True)
    assert abs(info['duration'] - 50) <= .05, info
    assert info['video']['packets'] == 1500, info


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
