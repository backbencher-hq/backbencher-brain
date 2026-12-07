import json,os,urllib.request,time
key=os.environ["JINA_API_KEY"]
S=json.load(open('.artifacts/embbench/samples.json'))[:128]
payload={"model":"jina-embeddings-v5-omni-small","task":"retrieval.passage","normalized":True,
         "input":[{"text":t} for t in S]}
req=urllib.request.Request("https://api.jina.ai/v1/embeddings",
    data=json.dumps(payload).encode(),
    headers={"Content-Type":"application/json","Authorization":f"Bearer {key}"})
with urllib.request.urlopen(req,timeout=300) as r: d=json.loads(r.read())
tok=d["usage"]["total_tokens"]
chars=sum(len(t) for t in S)
print(f"inputs={len(S)} chars={chars:,} tokens={tok:,} tokens/char={tok/chars:.3f}")
# extrapolate to the real corpus
DB_TOK=93099567*3  # total chars in corpus (dup of earlier) 
print(f"corpus chars ~93.1M -> estimated tokens ~{93099567*(tok/chars)/1e6:.1f}M")
