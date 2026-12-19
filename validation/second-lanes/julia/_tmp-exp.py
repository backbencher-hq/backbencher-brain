import pickle,json,collections,sqlite3,os,re
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
store_names=collections.defaultdict(list)
for name,qn,st,path,ls in db.execute("select s.name,s.qualified_name,s.symbol_type,f.relative_path,s.line_start from brain_symbol s join brain_file f on f.id=s.file_id where f.language='julia'"):
    store_names[name].append((qn,st,path,ls))
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
ex=[r for r in rows if r[1]=='exports']
vocab=json.load(open('validation/second-lanes/julia/_tmp-cvocab.json'))
allv=set().union(*[set(x) for x in vocab.values()])
gen=json.load(open('validation/second-lanes/julia/_tmp-gen3.json'))
def repo(f): return f.split('/',1)[0]
anydecl=collections.defaultdict(list)
for k,v in df.items():
    for x in v: anydecl[x[0]].append((k,x[1],x[2],x[3]))
imp=json.load(open('validation/second-lanes/julia/_tmp-explicit-imports.json'))
imp_by_file=collections.defaultdict(dict)
for nm,lst in imp['explicit'].items():
    for e in lst: imp_by_file[e['file']].setdefault(nm,[]).append(e)
def lineno_context(f,ln):
    lines=fl.get(f,[])
    return lines[ln-1] if 0<ln<=len(lines) else ''
# wildcard imports per file: scan lines in file for using/import tokens (rough)
imports_by_file=collections.defaultdict(set)
for f,lines in fl.items():
    for l in lines[:80]:
        t=l.strip()
        if t.startswith('using ') or t.startswith('import '):
            for tok in re.findall(r'[A-Za-z_][A-Za-z0-9_!]*', t):
                imports_by_file[f].add(tok)
c=collections.Counter()
for r in ex:
    leaf=r[3]; f=r[4]; ln=int(r[5]); t=r[2]
    tags=[]
    if leaf in allv: tags.append('rt')
    g=gen.get(leaf)
    if g and any(repo(x[0])==repo(f) for x in g): tags.append('gen')
    sd=[x for x in df.get(f,[]) if x[0]==leaf]
    if sd: tags.append('same-decl:'+sd[0][2])
    st=[x for x in store_names.get(leaf,[]) if x[2]==f] # hmm store path
    if st: tags.append('store-samefile')
    an=anydecl.get(leaf,[])
    if an: tags.append('anydecl')
    if leaf in imports_by_file.get(f,set()): tags.append('in-file-import-name')
    c[tuple(tags)]+=1
for k,v in c.most_common(): print(v,k)
