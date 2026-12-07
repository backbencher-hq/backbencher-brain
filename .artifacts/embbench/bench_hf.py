import json,time,urllib.request
samples=json.load(open('.artifacts/embbench/samples.json'))
URL="https://lamhieu-lightweight-embeddings.hf.space/v1/embeddings"
def call(texts,model="multilingual-e5-small"):
    payload={"input":texts,"model":model}
    req=urllib.request.Request(URL,data=json.dumps(payload).encode(),
        headers={"Content-Type":"application/json"})
    t=time.time()
    try:
        with urllib.request.urlopen(req,timeout=180) as r: body=r.read()
    except Exception as e:
        return time.time()-t, 0, str(e)[:120]
    return time.time()-t, len(json.loads(body).get("data",[])), None
# warm
dt,n,err=call(["warmup"]); print(f"warmup: {dt:.2f}s err={err}")
for bs in (1,8,32,64):
    dt,n,err=call(samples[:bs])
    if err: print(f"  batch={bs}: ERR {err}"); continue
    tp=n/dt
    print(f"  batch={bs:3d}: {dt:6.2f}s for {n:3d} -> {tp:6.1f}/sec")
