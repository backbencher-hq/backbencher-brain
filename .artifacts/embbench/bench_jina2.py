import json,time,urllib.request,os
from concurrent.futures import ThreadPoolExecutor
key=os.environ["JINA_API_KEY"]
S=json.load(open('.artifacts/embbench/samples.json'))
USE="jina-embeddings-v5-omni-small"
def call(texts):
    payload={"model":USE,"task":"retrieval.passage","normalized":True,"input":[{"text":t} for t in texts]}
    req=urllib.request.Request("https://api.jina.ai/v1/embeddings",
        data=json.dumps(payload).encode(),
        headers={"Content-Type":"application/json","Authorization":f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req,timeout=300) as r: b=r.read()
        return len(json.loads(b).get("data",[]))
    except Exception as e:
        raise e
for bs,par in ((128,2),(128,4),(256,2)):
    chunks=[S[i*bs:(i+1)*bs] for i in range(par)]
    chunks=[c for c in chunks if len(c)==bs]
    if not chunks: print(f"  bs={bs} par={par}: need {bs*par} samples"); continue
    t=time.time()
    try:
        with ThreadPoolExecutor(max_workers=par) as ex:
            res=list(ex.map(call,chunks))
        dt=time.time()-t; n=sum(res); tp=n/dt
        print(f"  bs={bs} par={par}: {tp:6.1f}/sec -> 411,989 in {411989/tp/60:6.1f} min")
    except Exception as e:
        print(f"  bs={bs} par={par}: ERR {str(e)[:100]}")
