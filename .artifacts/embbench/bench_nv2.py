import json,time,urllib.request
from concurrent.futures import ThreadPoolExecutor
key=json.load(open('.cmp/ab/whead/config.json'))['embedding_api_key']
samples=json.load(open('.artifacts/embbench/samples.json'))
pool=samples*8  # enough payloads
def batch(texts):
    payload={"input":texts,"model":"nvidia/nemotron-3.5-embed-8b","input_type":"passage"}
    req=urllib.request.Request("https://integrate.api.nvidia.com/v1/embeddings",
        data=json.dumps(payload).encode(),
        headers={"Content-Type":"application/json","Authorization":f"Bearer {key}"})
    t=time.time()
    with urllib.request.urlopen(req,timeout=300) as r: body=r.read()
    return time.time()-t, len(json.loads(body)['data'])
for bs in (64,128):
    try:
        dt,n=batch(pool[:bs]); tp=n/dt
        print(f"  single batch={bs}: {tp:.1f}/sec -> {411989/tp/60:.1f} min")
    except Exception as e:
        print(f"  batch={bs} ERR: {str(e)[:80]}")
# concurrent batches
for par in (4,8):
    try:
        t=time.time()
        with ThreadPoolExecutor(max_workers=par) as ex:
            res=list(ex.map(lambda i: batch(pool[i*32:(i+1)*32]), range(par)))
        dt=time.time()-t; n=sum(r[1] for r in res); tp=n/dt
        print(f"  {par} concurrent x32: {tp:.1f}/sec -> {411989/tp/60:.1f} min")
    except Exception as e:
        print(f"  par={par} ERR: {str(e)[:80]}")
