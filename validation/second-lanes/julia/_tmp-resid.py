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
# root->declared
declared_pkgs=collections.defaultdict(set)
for rel,v in projs.items():
    root=v['root']
    for d in v['deps']+v['extras']: declared_pkgs[root].add(d)
    for t,ds in v['targets'].items():
        for d in ds: declared_pkgs[root].add(d)
declared_all=set().union(*declared_pkgs.values()) if declared_pkgs else set()
pkgimp_by_file=collections.defaultdict(set)
for pkg,lst in pkgImports.items():
    for e in lst: pkgimp_by_file[e['file']].add(e['pkg'])
def file_root(f): return f.split('/',1)[0]
def pkg_absent(name): return name not in present
def samedecl(r): return any(x[0]==r[3] for x in df.get(r[4],[]))
resid=[]
for r in rows:
    f=r[4]; t=r[2]; leaf=r[3]
    if is_ir(r): continue
    if is_rt(r): continue
    if leaf in gen: continue
    if samedecl(r): continue
    samef=imp_by_file.get(f,{}).get(leaf,[])
    if samef and pkg_absent(samef[0]['pkg'].split('.')[0]): continue
    if '.' in t and pkg_absent(t.split('.')[0]): continue
    if r[1]=='decorates': continue
    if r[1]=='exports': continue
    resid.append(r)
print("resid",len(resid),"exports",sum(1 for r in resid if r[1]=='exports'))
print("by kind",collections.Counter(r[1] for r in resid))
c=collections.Counter(r[3] for r in resid)
print("distinct leaves",len(c))
for k,v in c.most_common(80): print(f"{v:4d} {k}")
