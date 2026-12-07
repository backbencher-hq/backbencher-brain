import json,os,time,urllib.request
from concurrent.futures import ThreadPoolExecutor
key=os.environ["JINA_API_KEY"]; S=json.load(open('.artifacts/embbench/samples.json'))[:512]
def call(texts):
    p={"model":"jina-embeddings-v5-omni-small","task":"retrieval.passage","normalized":True,
       "input":[{"text":t} for t in texts]}
    r=urllib.request.Request("https://api.jina.ai/v1/embeddings",data=json.dumps(p).encode(),
        headers={"Content-Type":"application/json","Authorization":f"Bearer {key}"})
    with urllib.request.urlopen(r,timeout=300) as f:
        d=json.loads(f.read())
    return len(d["data"]), d["usage"]["total_tokens"]
# measure sustained against the TOKEN meter, 64 per batch, serial, paced by real usage
tot_sym=0; tot_tok=0; t0=time.time()
for i in range(6):
    chunk=S[i*64:(i+1)*64]
    n,tok=call(chunk); tot_sym+=n; tot_tok+=tok
    el=time.time()-t0
    print(f"  batch {i+1}: {n} sym, {tok} tok, elapsed {el:.1f}s, tok/min={tot_tok/el*60:,.0f}")
VP=int(os.environ.get("VP","1"))
print(f"\n  serial: {tot_sym/(time.time()-t0):.1f} sym/sec = {tot_sym/(time.time()-t0)*60:.0f} sym/min")
