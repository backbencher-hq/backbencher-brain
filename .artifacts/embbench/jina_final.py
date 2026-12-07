import json,time,urllib.request,os
from concurrent.futures import ThreadPoolExecutor
key=os.environ["JINA_API_KEY"]; S=json.load(open('.artifacts/embbench/samples.json'))
def call(texts):
    payload={"model":"jina-embeddings-v5-omni-small","task":"retrieval.passage",
             "normalized":True,"input":[{"text":t} for t in texts]}
    req=urllib.request.Request("https://api.jina.ai/v1/embeddings",data=json.dumps(payload).encode(),
        headers={"Content-Type":"application/json","Authorization":f"Bearer {key}"})
    with urllib.request.urlopen(req,timeout=300) as r: return len(json.loads(r.read())["data"])
# sustained: 3 sequential waves of 128 x2 parallel
TP=[]
for wave in range(3):
    chunks=[S[i*128:(i+1)*128] for i in range(2)]
    t=time.time()
    with ThreadPoolExecutor(max_workers=2) as ex: res=list(ex.map(call,chunks))
    dt=time.time()-t; tp=sum(res)/dt; TP.append(tp)
    print(f"  wave {wave+1}: {tp:6.1f}/sec")
avg=sum(TP)/len(TP)
print(f"\n  SUSTAINED avg = {avg:.1f}/sec")
print(f"  411,989 symbols -> {411989/avg/60:.1f} min")
print(f"  45-min target needs 152.6/sec -> {'MET' if avg>=152.6 else 'NOT met'}")
