import json,os,urllib.request
key=os.environ["JINA_API_KEY"]
def emb(payload):
    req=urllib.request.Request("https://api.jina.ai/v1/embeddings",
        data=json.dumps(payload).encode(),
        headers={"Content-Type":"application/json","Authorization":f"Bearer {key}"})
    with urllib.request.urlopen(req,timeout=120) as r: return json.loads(r.read())["data"][0]["embedding"]
M="jina-embeddings-v5-omni-small"; T="hello world"
a=emb({"model":M,"input":[T],"input_type":"passage"})
b=emb({"model":M,"input":[T],"task":"retrieval.passage"})
c=emb({"model":M,"input":[T],"task":"retrieval.query"})
d=emb({"model":M,"input":[T]})
def diff(x,y): return sum(abs(p-q) for p,q in zip(x,y))/len(x)
print(f"input_type=passage vs task=retrieval.passage : {diff(a,b):.6f}")
print(f"task passage       vs task=query             : {diff(b,c):.6f}")
print(f"bare input         vs task=retrieval.passage : {diff(d,b):.6f}")
