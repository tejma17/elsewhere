#!/usr/bin/env python3
"""Local static-file preview only; Firebase Hosting serves production. No API endpoints."""
import json
import mimetypes
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
mimetypes.add_type('text/javascript', '.mjs')

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / 'public'), **kwargs)
    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        clean_routes = {
            '/legal/privacy': '/legal/privacy.html',
            '/legal/terms': '/legal/terms.html',
            '/ai/connections': '/ai/connections.html',
            '/ai/consent': '/ai/consent.html',
            '/ai/review': '/ai/review.html',
            '/ai/upload': '/ai/upload.html',
            '/ai/read-document': '/ai/read-document.html',
            '/itinerary': '/itinerary.html',
        }
        legacy_routes = {file: route for route, file in clean_routes.items()}
        legacy_routes['/index.html'] = '/'
        if path in legacy_routes:
            self.send_response(301)
            self.send_header('Location', legacy_routes[path] + (f'?{parsed.query}' if parsed.query else ''))
            self.end_headers()
            return
        if path in clean_routes:
            self.path = clean_routes[path] + (f'?{parsed.query}' if parsed.query else '')
            super().do_GET()
            return
        if path in ('/', '/trips', '/join', '/you', '/connections', '/uploads', '/notifications', '/notifications/', '/how-to-use', '/how-to-use/', '/auth/callback') or path.startswith('/trips/'):
            self.path = '/index.html'
        super().do_GET()
    def end_headers(self):
        # Read on each response so security-policy edits do not need a restart.
        common_headers = json.loads((ROOT / 'firebase.json').read_text())['hosting']['headers'][0]['headers']
        headers = {header['key']: header['value'] for header in common_headers}
        if urlparse(self.path).path == '/config.js':
            headers['Cache-Control'] = 'no-store'
        for key, value in headers.items():
            self.send_header(key, value)
        super().end_headers()

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4173)
    args = parser.parse_args()
    print(f'Elsewhere preview: http://127.0.0.1:{args.port}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', args.port), Handler).serve_forever()
