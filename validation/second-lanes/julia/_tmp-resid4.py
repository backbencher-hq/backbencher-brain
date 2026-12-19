import pickle,json,collections,sqlite3,os,re
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
store_exact=set(); store_leaf=set()
for name,qn in db.execute("select s.name,s.qualified_name from brain_symbol s"):
    store_exact.add(name); store_leaf.add(name.rsplit('.',1)[-1])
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
gen=json.load(open('validation/second-lanes/julia/_tmp-gen.json'))
imp=json.load(open('validation/second-lanes/julia/_tmp-explicit-imports.json'))
explicit=imp['explicit']
imp_by_file=collections.defaultdict(dict)
for nm,lst in explicit.items():
    for e in lst: imp_by_file[e['file']].setdefault(nm,[]).append(e)
projs=json.load(open('validation/second-lanes/julia/_tmp-projects.json'))
stage='.tmp-julia-stage'
present=set()
for rel in projs:
    txt=open(os.path.join(stage,rel),encoding='utf-8',errors='ignore').read()
    m=re.search(r'^\s*name\s*=\s*"([^"]+)"',txt,re.M)
    if m: present.add(m.group(1))
for d in os.listdir(os.path.join(stage,'julia','stdlib')): present.add(d)
present.update(['Base','Core','Compiler','JuliaSyntax','JuliaLowering','Dates','LibGit2','Random','REPL','InteractiveUtils','SparseArrays','LinearAlgebra','Statistics','Distributed','Downloads','SHA','Markdown','Printf','Unicode','Serialization','Sockets','Test','Profile','Logging','Mmap','Base64','CRC32c','Artifacts','Libdl','TOML','UUIDs','Future','FileWatching','SharedArrays','SuiteSparse','StyledStrings','ArgTools','DelimitedFiles','JuliaSyntaxHighlighting','LazyArtifacts','LibCURL','NetworkOptions','Tar','Pkg'])
def samedecl(r): return any(x[0]==r[3] for x in df.get(r[4],[]))
anydecl=set()
for k,v in df.items():
    for x in v: anydecl.add(x[0])
resid=[]
for r in rows:
    f=r[4]; t=r[2]; leaf=r[3]
    if is_ir(r) or is_rt(r) or leaf in gen or samedecl(r) or r[1] in ('decorates','exports'): continue
    samef=imp_by_file.get(f,{}).get(leaf,[])
    if samef and samef[0]['pkg'].split('.')[0] not in present: continue
    if '.' in t and t.split('.')[0] not in present: continue
    resid.append(r)
print("resid",len(resid))
# print 120 residuals sorted by file
for r in resid[:0]: pass
import random
random.seed(1)
for r in random.sample(resid, 80):
    f=r[4]; leaf=r[3]; ln=int(r[5]); lines=fl.get(f,[])
    src=lines[ln-1] if ln-1<len(lines) else ''
    # context imports
    pkgimp=set()
    for nm,lst in imp_by_file.get(f,{}).items():
        pass
    print(f"{r[1]:9s} {f.replace('julia/','',1):48s}:{ln:<5d} {r[2]:34s} | {src[:70]}")
