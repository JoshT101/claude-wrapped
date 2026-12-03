"""Local server for site/ that behaves like Cloudflare Pages: it sends every header in
site/_headers (so the CSP is enforced while testing) and the right file types.
Run it with `npm run serve`, then open http://127.0.0.1:50960/."""
import functools
import http.server
import pathlib

SITE = pathlib.Path(__file__).resolve().parent.parent / 'site'
PORT = 50960
TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.woff2': 'font/woff2',
         '.m4a': 'audio/mp4', '.json': 'application/json', '.css': 'text/css', '.html': 'text/html'}


def site_headers():
    """Headers listed under '/*' in site/_headers (the only rule the site uses)."""
    path = SITE / '_headers'
    headers, current = [], None
    if path.exists():
        for line in path.read_text(encoding='utf-8').splitlines():
            if not line.strip():
                continue
            if not line[0].isspace():
                current = line.strip()
            elif current == '/*' and ':' in line:
                name, value = line.strip().split(':', 1)
                headers.append((name.strip(), value.strip()))
    return headers


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **TYPES}

    def end_headers(self):
        for name, value in site_headers():
            self.send_header(name, value)
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *args):
        pass


def make_server(port=PORT):
    handler = functools.partial(Handler, directory=str(SITE))
    return http.server.ThreadingHTTPServer(('127.0.0.1', port), handler)


if __name__ == '__main__':
    print(f'Serving site/ at http://127.0.0.1:{PORT}/')
    make_server().serve_forever()
