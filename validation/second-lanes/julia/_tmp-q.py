import json,collections,sqlite3,os,re
d=json.load(open('validation/second-lanes/julia/_tmp-cls2.json'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
rows={ (r[4],r[5],r[3],r[2],r[1]):r for r in [l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]}
# store symbols maps
s_by_name=collections.defaultdict(list); s_by_qn=collections.defaultdict(list)
mods=set()
for name,qn,st,path,ln in db.execute("select s.name,s.qualified_name,s.symbol_type,f.relative_path,s.line_start from brain_symbol s join brain_file f on f.id=s.file_id where f.language='julia'"):
    s_by_name[name].append((qn,st,path,ln)); s_by_qn[qn].append((name,st,path,ln))
    if st=='module': mods.add(name); mods.add(qn)
# corpus modules from source
stage='.tmp-julia-stage'
corpus_mods=set(mods)
for root in os.listdir(stage):
    for dp,dn,fn in os.walk(os.path.join(stage,root)):
        for f in fn:
            if not f.endswith('.jl'): continue
            try: txt=open(os.path.join(dp,f),encoding='utf-8',errors='ignore').read()
            except: continue
            for l in txt.split('\n'):
                t=l.strip()
                if t.startswith('module ') or t.startswith('baremodule '):
                    nm=t.split()[1].split('(')[0].strip()
                    if nm: corpus_mods.add(nm)
for cause in ['julia-absent-dependency-qualified','julia-qualified-unknown-root','julia-qualified-symbol-undeclared','julia-qualified-leaf-declared-elsewhere','julia-qualified-declared-unbound','julia-qualified-extension']:
    rs=[(rows[tuple(r[:5])],c) for r,c in d if c==cause] if False else [r for r,c in d if c==cause]
    # d entries are [r,c]; rows dict key wrong ordering (r is list) -> use direct
    rs=[r for r,c in d if c==cause]
    print("==",cause,len(rs))
    roots=collections.Counter(r[2].split('.')[0] for r in rs)
    print(" roots:",roots.most_common(20))
    c2=collections.Counter()
    import json as J
    projs=J.load(open('validation/second-lanes/julia/_tmp-projects.json'))
    for r in rs[:30]:
        t=r[2]; leaf=r[3]; root=t.split('.')[0]
        print(f"   {r[4].replace('julia/','',1):46s}:{r[5]:<5s} {t:42s} storeQ={len(s_by_qn.get(t,[]))} storeLeaf={len(s_by_name.get(leaf,[]))} mod?={root in corpus_mods} | {r[6][:60]}")
