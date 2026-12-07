import json,time,urllib.request,statistics
from concurrent.futures import ThreadPoolExecutor
samples=json.load(open('.artifacts/embbench/samples.json'))
def embed(t):
    req=urllib.request.Request("http://localhost:11434/api/embeddings",
        data=json.dumps({"model":"nomic-embed-text","prompt":t}).encode(),
        headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=300) as r: r.read()
# warm
embed("warmup"); embed("warmup2")
for workers in (4,8,16):
    batch=samples[:32]
    t=time.time()
    with ThreadPoolExecutor(max_workers=workers) as ex:
        list(ex.map(embed,batch))
    dt=time.time()-t; tp=len(batch)/dt
    print(f"  {workers:2d} workers: {tp:6.2f}/sec  -> 411,989 in {411989/tp/60:8.1f} min")
