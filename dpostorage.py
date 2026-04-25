#!/usr/bin/env python3
"""
dpostorage.py — One-shot LAN receiver for DPO Collector.

Listens on 0.0.0.0:5678 (or the port you pass as argv[1]) and appends
incoming JSONL batches to dpo_YYYY-MM-DD.jsonl in the current directory.

Usage:
    python dpostorage.py          # port 5678
    python dpostorage.py 9000     # custom port

No pip dependencies — stdlib only.
"""

import json
import sys
import os
import threading
from datetime import datetime, timezone
from http.server import HTTPServer, BaseHTTPRequestHandler

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5678

CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
}

# Guards concurrent file writes from multiple HTTP threads.
_write_lock = threading.Lock()
# Running line counts per file, avoids O(n) re-scan on every request.
_line_counts: dict[str, int] = {}


def _init_count(filename: str) -> int:
    """Count existing lines once on first access, then track incrementally."""
    try:
        with open(filename, 'rb') as f:
            return sum(1 for _ in f)
    except FileNotFoundError:
        return 0


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002
        print(f"  [{self.address_string()}] {format % args}")

    def _send(self, status=200, body=b'', content_type='text/plain'):
        self.send_response(status)
        for k, v in CORS.items():
            self.send_header(k, v)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(204)

    def do_GET(self):
        if self.path == '/health':
            self._send(200, b'ok')
        else:
            self._send(404, b'not found')

    def do_POST(self):
        if self.path != '/collect':
            self._send(404, b'not found')
            return

        length = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(length).decode('utf-8')

        pairs = []
        for line in body.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                pairs.append(json.loads(line))
            except json.JSONDecodeError as exc:
                print(f"  [warn] skipping malformed line: {exc}")

        if pairs:
            date = datetime.now(timezone.utc).strftime('%Y-%m-%d')
            filename = f'dpo_{date}.jsonl'
            lines = self._append_pairs(filename, pairs)
            print(f"  Saved {len(pairs)} pair(s) → {filename}  (total lines: {lines})")

        self._send(200, str(len(pairs)).encode())

    def _append_pairs(self, filename: str, pairs: list) -> int:
        with _write_lock:
            if filename not in _line_counts:
                _line_counts[filename] = _init_count(filename)
            with open(filename, 'a', encoding='utf-8') as f:
                for pair in pairs:
                    f.write(json.dumps({
                        'prompt':   pair.get('prompt', ''),
                        'chosen':   pair.get('chosen', ''),
                        'rejected': pair.get('rejected', ''),
                    }, ensure_ascii=False) + '\n')
            _line_counts[filename] += len(pairs)
            return _line_counts[filename]


if __name__ == '__main__':
    server = HTTPServer(('0.0.0.0', PORT), Handler)
    cwd = os.getcwd()
    print(f"DPO Storage server running")
    print(f"  Listening : http://0.0.0.0:{PORT}")
    print(f"  Writing to: {cwd}/dpo_YYYY-MM-DD.jsonl")
    print(f"  Stop with : Ctrl+C\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')
