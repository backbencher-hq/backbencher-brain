import json, time, urllib.request, statistics, sys
samples=json.load(open('.artifacts/embbench/samples.json'))[:20]
def embed(text):
    req=urllib.request.Request("http://localhost:11434/api/embeddings",
        data=json.dumps({"model":"nomic-embed-text","prompt":text}).encode(),
        headers={"Content-Type":"application/json"})
    t=time.time()
    with urllib.request.urlopen(req, timeout=180) as r: r.read()
    return time.time()-t
embed("warmup")
ts=[embed(s) for s in samples]
print(f"sequential: mean={statistics.mean(ts)*1000:.0f}ms median={statistics.median(ts)*1000:.0f}ms max={max(ts)*1000:.0f}ms")
tput=len(samples)/sum(ts)
print(f"throughput {tput:.2f}/sec")
for n,lbl in ((411989,'remaining'),(420675,'full')):
    print(f"  {lbl} {n:,} -> {n/tput/60:.1f} min")
