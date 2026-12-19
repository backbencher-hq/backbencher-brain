import pickle,json,collections,sqlite3,os,re
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
# store name sets
store_names=collections.defaultdict(list)
for name,qn,st,path,ls in db.execute("select s.name,s.qualified_name,s.symbol_type,f.relative_path,s.line_start from brain_symbol s join brain_file f on f.id=s.file_id"):
    store_names[name].append((qn,st,path,ls))
store_leaves=collections.defaultdict(list)
for name, lst in store_names.items():
    store_leaves[name.rsplit('.',1)[-1]].append((name,lst))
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
resid=[]
for r in rows:
    f=r[4]; t=r[2]; leaf=r[3]
    if is_ir(r) or is_rt(r) or leaf in gen or samedecl(r) or r[1] in ('decorates','exports'): continue
    samef=imp_by_file.get(f,{}).get(leaf,[])
    if samef and samef[0]['pkg'].split('.')[0] not in present: continue
    if '.' in t and t.split('.')[0] not in present: continue
    resid.append(r)
print("resid",len(resid))
c=collections.Counter()
for r in resid:
    leaf=r[3]
    in_store = leaf in store_names or leaf in store_leaves
    # decl anywhere corpus (source scan)
    in_any_decl = bool(df.get(r[4]) and any(x[0]==leaf for x in df[r[4]])) or any(x[0]==leaf for k in df for x in df[k])
    # expensive! prebuild set
