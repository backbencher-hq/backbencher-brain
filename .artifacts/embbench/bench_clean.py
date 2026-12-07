import json,time,urllib.request,statistics
samples=json.load(open('.artifacts/embbench/samples.json'))
def embed(t):
    req=urllib.request.Request("http://localhost:11434/api/embeddings",
        data=json.dumps({"model":"nomic-embed-text","prompt":t}).encode(),
        headers={"Content-Type":"application/json"})
    s=time.time()
    with urllib.request.urlopen(req,timeout=300) as r: r.read()
    return time.time()-s
embed("warmup")
batch=samples[1:11]
ts=[]
for t in batch:
    ts.append(embed(t))
tp=len(ts)/sum(ts)
print(f"n={len(ts)} mean={statistics.mean(ts)*1000:.0f}ms median={statistics.median(ts)*1000:.0f}ms")
print(f"throughput={tp:.2f}/sec")
print(f"411,989 remaining -> {411989/tp/3600:.1f} hours")
print(f"budget 45 min needs {411989/(45*60):.0f}/sec")
