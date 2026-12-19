import json,collections,pickle
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
vocab=json.load(open('validation/second-lanes/julia/_tmp-cvocab.json'))
allv=set().union(*[set(x) for x in vocab.values()])
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
rt_prefixes={'Core','Base','Intrinsics','Core.Intrinsics','Core.Compiler','Base.CoreLogging'}
def qualified_root(t):
    return t.rsplit('.',1)[0] if '.' in t else ''
# 1 IR rows
ir=[r for r in rows if r[4].endswith('_ir.jl')]
# 2 runtime
def isrt(r):
    t=r[2]; leaf=r[3]
    if leaf not in allv: return False
    q=qualified_root(t)
    if q and q not in rt_prefixes: return False
    return True
rt=[r for r in rows if isrt(r)]
print("ir",len(ir),"runtime",len(rt))
# 3 decorator
dec=[r for r in rows if r[1]=='decorates']
print("decorates",len(dec))
# 4 exports
exp=[r for r in rows if r[1]=='exports']
print("exports",len(exp))
rest=[r for r in rows if r not in ir and r not in rt and r[1]!='decorates' and r[1]!='exports']
print("rest",len(rest))
# rest same-file decl
same=[r for r in rest if any(x[0]==r[3] for x in df.get(r[4],[]))]
print("rest same-file decl",len(same))
# rest imports
imp=json.load(open('validation/second-lanes/julia/_tmp-explicit-imports.json'))
explicit=imp['explicit']; pkgImports=imp['pkgImports']
# build pkg -> dep declared packages from project files
import re,os
projs=json.load(open('validation/second-lanes/julia/_tmp-projects.json'))
# map repo root -> deps set
rootdeps=collections.defaultdict(set)
for rel,v in projs.items():
    root=v['root']
    # julia root: project at julia/Project.toml absent; project files at sublevels
    for d in v['deps']+v['extras']:
        rootdeps[root].add(d)
# also targets
for rel,v in projs.items():
    root=v['root']
    for t,ds in v['targets'].items():
        for d in ds: rootdeps[root].add(d)
print("rootdeps", {k:sorted(v)[:4] for k,v in rootdeps.items()})
# explicit import same file / any
def implookup(name):
    return explicit.get(name,[])
import_file=collections.Counter()
for r in rest:
    imp_any=implookup(r[3])
    samef=[x for x in imp_any if x['file']==r[4]]
    import_file['same-file' if samef else ('any' if imp_any else 'none')]+=1
print(import_file)
