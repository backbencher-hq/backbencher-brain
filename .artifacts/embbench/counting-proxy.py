#!/usr/bin/env python3
"""Counting proxy between bb and Jina. Forwards /v1/embeddings and records exactly what the
provider was asked for, so the savings are measured on the PROVIDER side, not inferred."""
import json, os, sys, time, threading, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

UPSTREAM = "https://api.jina.ai/v1/embeddings"
KEY = os.environ["JINA_API_KEY"]
STATS = "<corpus-root>/mcp/backbencher-brain/.artifacts/embbench/proxy-stats.json"
lock = threading.Lock()
state = {"requests": 0, "inputs": 0, "tokens": 0, "chars": 0, "errors": 0,
         "texts": [], "started": time.time()}
TEXT_LOG_CAP = 300000

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        if not self.path.endswith("/embeddings"):
            self.send_response(404); self.end_headers(); return
        raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        try:
            j = json.loads(raw)
        except Exception:
            self.send_response(400); self.end_headers(); return
        inp = j.get("input")
        texts = inp if isinstance(inp, list) else [inp]
        flat = [ (t.get("text") if isinstance(t, dict) else t) or "" for t in texts ]
        req = urllib.request.Request(UPSTREAM, data=raw,
            headers={"Content-Type": "application/json", "Authorization": f"Bearer {KEY}"})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                body = r.read(); code = r.status
        except Exception as e:
            with lock:
                state["errors"] += 1
                self.send_response(502); self.end_headers(); self.wfile.write(str(e).encode()); return
        try:
            d = json.loads(body); tok = int(d.get("usage", {}).get("total_tokens", 0) or 0)
        except Exception:
            tok = 0
        with lock:
            state["requests"] += 1
            state["inputs"] += len(flat)
            state["tokens"] += tok
            state["chars"] += sum(len(x) for x in flat)
            if len(state["texts"]) < TEXT_LOG_CAP:
                state["texts"].extend(flat)
            snap = {k: v for k, v in state.items() if k != "texts"}
            snap["elapsed_s"] = round(time.time() - state["started"], 1)
            with open(STATS, "w") as f: json.dump(snap, f)
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("PROXY_PORT", "18766"))), H).serve_forever()
