import pickle,json,collections,sqlite3,os,re
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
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
explicit=imp['explicit']; pkgImports=imp['pkgImports']
imp_by_file=collections.defaultdict(dict)
for nm,lst in explicit.items():
    for e in lst: imp_by_file[e['file']].setdefault(nm,[]).append(e)
stage='.tmp-julia-stage'
projs=json.load(open('validation/second-lanes/julia/_tmp-projects.json'))
present=set()
for rel in projs:
    txt=open(os.path.join(stage,rel),encoding='utf-8',errors='ignore').read()
    m=re.search(r'^\s*name\s*=\s*"([^"]+)"',txt,re.M)
    if m: present.add(m.group(1))
for d in os.listdir(os.path.join(stage,'julia','stdlib')): present.add(d)
present.update(['Base','Core','Compiler','JuliaSyntax','JuliaLowering','Dates','LibGit2','Random','REPL','InteractiveUtils','SparseArrays','LinearAlgebra','Statistics','Distributed','Downloads','SHA','Markdown','Printf','Unicode','Serialization','Sockets','Test','Profile','Logging','Mmap','Base64','CRC32c','Artifacts','Libdl','TOML','UUIDs','Future','FileWatching','SharedArrays','SuiteSparse','StyledStrings','ArgTools','DelimitedFiles','JuliaSyntaxHighlighting','LazyArtifacts','LibCURL','NetworkOptions','Tar','Pkg'])
declared_pkgs=collections.defaultdict(set)
for rel,v in projs.items():
    root=v['root']
    for d in v['deps']+v['extras']: declared_pkgs[root].add(d)
    for t,ds in v['targets'].items():
        for d in ds: declared_pkgs[root].add(d)
pkgimp_by_file=collections.defaultdict(set)
for pkg,lst in pkgImports.items():
    for e in lst: pkgimp_by_file[e['file']].add(e['pkg'])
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
# qualified roots
qroots=collections.Counter()
bare=[]
for r in resid:
    t=r[2]
    if '.' in t: qroots[t.split('.')[0]]+=1
    else: bare.append(r)
print("qualified roots:",qroots.most_common(30))
print("bare",len(bare),"qualified",len(resid)-len(bare))
# bare: check imported (any file) from present package / stdlib / same file
imported_any=collections.Counter()
for r in bare:
    lst=imp_by_file.get(r[4],{}).get(r[3],[])
    if lst:
        pkgs=sorted(set(x['pkg'] for x in lst))
        imported_any[tuple(pkgs)]+=1
    else:
        imported_any['<none>']+=1
print("bare explicit import in same file:",imported_any.most_common(25))
