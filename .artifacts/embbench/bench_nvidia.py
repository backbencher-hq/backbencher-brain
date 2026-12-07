import json,time,urllib.request
key=json.load(open('.cmp/ab/whead/config.json'))['embedding_api_key']
samples=json.load(open('.artifacts/embbench/samples.json'))
def embed_batch(texts):
    payload={"input":texts,"model":"nvidia/nemotron-3.5-embed-8b","input_type":"passage"}
    req=urllib.request.Request("https://integrate.api.nvidia.com/v1/embeddings",
        data=json.dumps(payload).encode(),
        headers={"Content-Type":"application/json","Authorization":f"Bearer {key}"})
    t=time.time()
    with urllib.request.urlopen(req,timeout=300) as r: body=r.read()
    return time.time()-t, len(json.loads(body)['data'])
for bs in (16,32):
    try:
        dt,n=embed_batch(samples[:bs])
        tp=n/dt
        print(f"  batch={bs}: {dt:.2f}s for {n} -> {tp:.1f}/sec -> 411,989 in {411989/tp/60:.1f} min")
    except Exception as e:
        print(f"  batch={bs} ERR: {str(e)[:100]}")
