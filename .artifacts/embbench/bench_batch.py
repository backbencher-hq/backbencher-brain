import json,time,urllib.request
samples=json.load(open('.artifacts/embbench/samples.json'))
def post(url,payload):
    req=urllib.request.Request(url,data=json.dumps(payload).encode(),
        headers={"Content-Type":"application/json"})
    t=time.time()
    with urllib.request.urlopen(req,timeout=600) as r: body=r.read()
    return time.time()-t, body
# warm
post("http://localhost:11434/api/embed", {"model":"nomic-embed-text","input":["warm"]})
for bs in (8,32,64):
    batch=samples[:bs]
    try:
        dt,body=post("http://localhost:11434/api/embed",{"model":"nomic-embed-text","input":batch})
        n=len(json.loads(body).get("embeddings",[]))
        print(f"  /api/embed batch={bs}: {dt:.2f}s for {n} -> {n/dt:6.2f}/sec -> 411,989 in {411989/(n/dt)/60:7.1f} min")
    except Exception as e:
        print(f"  batch={bs} FAILED: {str(e)[:90]}")
