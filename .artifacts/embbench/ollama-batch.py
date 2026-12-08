import json, time, urllib.request
texts = ["retries", "timeout", "line", "stale", "confidence", "isExternal", "depth", "validateToken",
         "SessionService", "MAX_RETRIES", "nextSeq", "handleRequest", "parseConfig", "loadModule",
         "export class Foo { bar(): void {} }", "function baz(a: number) { return a }"]
def batch(ts):
    req = urllib.request.Request("http://localhost:11434/v1/embeddings",
        data=json.dumps({"model":"nomic-embed-text","input":ts}).encode(),
        headers={"Content-Type":"application/json"})
    s=time.time()
    with urllib.request.urlopen(req, timeout=300) as r: d=json.loads(r.read())
    return time.time()-s, len(d["data"])
batch(["warm"])
for n in (8, 16, 32):
    dt,got = batch(texts[:n])
    print(f"  batch={n:3}: {dt:6.2f}s for {got:2} -> {got/dt:5.2f}/sec -> 76,719 texts in {76719/(got/dt)/60:.1f} min")
