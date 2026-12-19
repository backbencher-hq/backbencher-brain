import pickle,json,collections,sqlite3,os
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
serr=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
vocab=json.load(open('validation/second-lanes/julia/_tmp-cvocab.json'))
allv=set().union(*[set(x) for x in vocab.values()])
RT_PREFIXES={'Core','Base','Intrinsics','Core.Intrinsics','Core.Compiler','Base.CoreLogging'}
def qual_of(t):
    return t.rsplit('.',1)[0] if '.' in t else ''
def is_rt(r):
    leaf=r[3]; t=r[2]
    if leaf not in allv: return False
    q=qual_of(t)
    if q and q not in RT_PREFIXES: return False
    return True
# IR
def is_ir(r):
    return r[4].under.endswith('_ir.jl') if False else r[4].endswith('_ir.jl')
# generated from crude gen; refine later
gen=json.load(open('validation/second-lanes/julia/_tmp-gen.json'))
# an explicit "declaring" generator site list? crudely gen keys
# same-file decl
def samedecl(r):
    return any(x[0]==r[3] for x in df.get(r[4],[]))
# imports
imp=json.load(open('validation/second-lanes/julia/_tmp-explicit-imports.json'))
explicit=imp['explicit']; pkgImports=imp['pkgImports']
# package source presence
stage='.tmp-julia-stage'
roots=set(os.listdir(stage))
projs=json.load(open('validation/second-lanes/julia/_tmp-projects.json'))
# map package names with sources: repo root dirs and project names; julia stdlib dirs; JuliaSyntax/Compiler/JuliaLowering/Base/Core
present=set()
for root in roots:
    present.add(root.replace('.jl','') if root.endswith('.jl') else root)
for rel in projs:
    # project name from toml not captured; derive from root
    pass
# read name fields quickly
import re
for rel in projs:
    p=os.path.join(stage,rel)
    txt=open(p,encoding='utf-8',errors='ignore').read()
    m=re.search(r'^\s*name\s*=\s*"([^"]+)"',txt,re.M)
    if m: present.add(m.group(1))
for d in os.listdir(os.path.join(stage,'julia','stdlib')):
    present.add(d)
present.update(['Base','Core','Compiler','JuliaSyntax','JuliaLowering','Dates','LibGit2','Random','REPL','InteractiveUtils','SparseArrays','LinearAlgebra','Statistics','Distributed','Downloads','SHA','Markdown','Printf','Unicode','Serialization','Sockets','Test','Profile','Logging','Mmap','Base64','CRC32c','Artifacts','Libdl','TOML','UUIDs','Future','FileWatching','SharedArrays','SuiteSparse','StyledStrings','ArgTools','DelimitedFiles','JuliaSyntaxHighlighting','LazyArtifacts','LibCURL','NetworkOptions','Tar','Pkg'])
# deps declared anywhere
declared_pkgs=collections.defaultdict(set)
for rel,v in projs.items():
    root=v['root']
    for d in v['deps']+v['extras']:
        declared_pkgs[root].add(d)
    for t,ds in v['targets'].items():
        for d in ds: declared_pkgs[root].add(d)
# explicit import index by file+name
imp_by_file=collections.defaultdict(dict)
for nm,lst in explicit.items():
    for e in lst:
        imp_by_file[e['file']].setdefault(nm,[]).append(e)
# package import by file
pkgimp_by_file=collections.defaultdict(set)
for pkg,lst in pkgImports.items():
    for e in lst:
        pkgimp_by_file[e['file']].add(e['pkg'])
def file_root(f):
    return f.split('/',1)[0]
def pkg_absent(name):
    return name not in present and name not in ('Base','Core','julia')
def pkg_declared_in_file(f, pkg):
    return pkg in pkgimp_by_file.get(f,set()) or pkg in declared_pkgs.get(file_root(f),set())
# classify attempt
cats=collections.Counter(); ex=collections.defaultdict(list)
for r in rows:
    f=r[4]; t=r[2]; leaf=r[3]
    if is_ir(r):
        cats['ir-fixture']+=1; continue
    if is_rt(r):
        cats['runtime']+=1; continue
    # generated crude
    if leaf in gen:
        cats['generated']+=1; continue
    if samedecl(r):
        cats['same-file-decl']+=1; continue
    # imports
    samef=imp_by_file.get(f,{}).get(leaf,[])
    if samef:
        pkg=samef[0]['pkg'].split('.')[0]
        if pkg_absent(pkg):
            cats['absent-pkg-import-samefile']+=1
        else:
            cats['pkg-import-other']+=1
        continue
    # qualified
    if '.' in t:
        q=t.split('.')[0]
        if pkg_absent(q):
            cats['absent-pkg-qualified']+=1; continue
    # decorator
    if r[1]=='decorates':
        cats['decorator']+=1; continue
    cats['residual']+=1
for k,v in cats.most_common(): print(f"{v:5d} {k}")
