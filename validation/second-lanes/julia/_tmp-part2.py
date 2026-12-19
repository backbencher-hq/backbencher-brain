import pickle,json,collections,sqlite3,os,re
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
store_names=collections.defaultdict(list)
for name,qn,st,path,ls in db.execute("select s.name,s.qualified_name,s.symbol_type,f.relative_path,s.line_start from brain_symbol s join brain_file f on f.id=s.file_id where f.language='julia'"):
    store_names[name].append((qn,st,path,ls))
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
vocab=json.load(open('validation/second-lanes/julia/_tmp-cvocab.json'))
allv=set().union(*[set(x) for x in vocab.values()])
RT_PREFIXES={'Core','Base','Intrinsics','Core.Intrinsics','Core.Compiler','Base.CoreLogging'}
def qual_of(t): return t.rsplit('.',1)[0] if '.' in t else ''
def is_rt(r):
    if r[3] not in allv: return False
    q=qual_of(r[2])
    return (not q) or q in RT_PREFIXES
def is_ir(r): return r[4].endswith('_ir.jl')
gen=json.load(open('validation/second-lanes/julia/_tmp-gen3.json'))
def repo(f): return f.split('/',1)[0]
def gensame(r):
    g=gen.get(r[3])
    return g and any(repo(x[0])==repo(r[4]) for x in g)
# counts
c=collections.Counter()
for r in rows:
    if is_rt(r): c['rt']+=1; continue
    if r[1]=='decorates': c['decorates']+=1; continue
    if r[1]=='exports': c['exports']+=1; continue
    if is_ir(r): c['ir']+=1; continue
    if gensame(r): c['gen-same-repo']+=1; continue
    c['other']+=1
print(c)
# gen same repo list by leaf
glist=collections.Counter(r[3] for r in rows if not is_rt(r) and r[1] not in ('exports','decorates') and not is_ir(r) and gensame(r))
print("gen leaves",len(glist),glist.most_common(40))
print("gen rows",sum(glist.values()))
