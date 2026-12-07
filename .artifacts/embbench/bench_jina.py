import json,time,urllib.request,os
key=os.environ["JINA_API_KEY"]
samples=json.load(open('.artifacts/embbench/samples.json'))
USE="jina-embeddings-v5-omni-small"
def call(texts):
    payload={"model":USE,"task":"retrieval.passage","normalized":True,
             "input":[{"text":t} for t in texts]}
    req=urllib.request.Request("https://api.jina.ai/v1/embeddings",
        data=json.dumps(payload).encode(),
        headers={"Content-Type":"application/json","Authorization":f"Bearer {key}"})
    t=time.time()
    try:
        with urllib.request.urlopen(req,timeout=180) as r: b=r.read()
    except Exception as e:
        return time.time()-t,0,str(e)[:150]
    d=json.loads(b)
    return time.time()-t, len(d.get("data",[])), None
for bs in (1,16,64,128):
    dt,n,err=call(samples[:bs])
    if err: print(f"  batch={bs:3}: ERR {err}"); continue
    tp=n/dt
    print(f"  batch={bs:3}: {dt:6.2f}s for {n:3d} -> {tp:6.1f}/sec -> 411,989 in {411989/tp/60:6.1f} min")
