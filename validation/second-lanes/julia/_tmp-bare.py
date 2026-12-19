import json,collections,os,re,pickle
stage='.tmp-julia-stage'
d=json.load(open('validation/second-lanes/julia/_tmp-cls2.json'))
rows=[r for r,c in d if c=='julia-bare-undeclared-corpus']
projs=json.load(open('validation/second-lanes/julia/_tmp-projects.json'))
present=set()
for rel in projs:
    txt=open(os.path.join(stage,rel),encoding='utf-8',errors='ignore').read()
    m=re.search(r'^\s*name\s*=\s*"([^"]+)"',txt,re.M)
    if m: present.add(m.group(1))
present.update(['Base','Core','Compiler','JuliaSyntax','JuliaLowering','Random','REPL','InteractiveUtils','Dates','LibGit2','Artifacts','Base64','CRC32c','FileWatching','Future','Logging','Markdown','Mmap','Printf','Profile','Serialization','SharedArrays','Sockets','SuiteSparse_jll','Test','TOML','Unicode','UUIDs'])
for x in os.listdir(stage): present.add(x.replace('.jl',''))
for x in os.listdir(os.path.join(stage,'julia','stdlib')): present.add(x); present.add(x.replace('_jll',''))
def parse_project(path):
    out={'deps':set()}; sec=None
    try: txt=open(path,encoding='utf-8',errors='ignore').read()
    except: return out
    for l in txt.split('\n'):
        s=l.strip()
        if s.startswith('[') and s.endswith(']'): sec=s[1:-1].strip().lower(); continue
        if sec in ('deps','extras','weakdeps') and '=' in s:
            k=s.split('=',1)[0].strip()
            if k and (k[0].isalpha() or k[0]=='_'): out['deps'].add(k)
        if sec=='targets' and '=' in s:
            for tok in s.split('=',1)[1].replace('[',' ').replace(']',' ').replace(',',' ').replace('"',' ').split():
                if tok not in ('deps','extras','weakdeps'): out['deps'].add(tok)
    return out
projcache={}
def project_of(rel):
    dd=os.path.dirname(rel)
    while True:
        p=os.path.join(stage,dd,'Project.toml') if dd else os.path.join(stage,'Project.toml')
        if os.path.exists(p):
            if p not in projcache: projcache[p]=parse_project(p)
            return dd, projcache[p]
        if not dd: return '',{'deps':set()}
        dd=os.path.dirname(dd)
# imports per file: any `using`/`import` pkg list
def is_id(c): return c.isalnum() or c=='_' or ord(c)>127
def imports_in_file(rel):
    try: lines=open(os.path.join(stage,rel),encoding='utf-8',errors='ignore').read().split('\n')
    except: return []
    out=[]
    for i,l in enumerate(lines):
        s=l.strip()
        if s.startswith('using ') or s.startswith('import '):
            body=s.split(' ',1)[1].strip()
            # strip comments naive
            body=body.split('#')[0]
            for item in body.split(','):
                it=item.strip()
                if not it: continue
                if ':' in it: it=it.split(':',1)[0].strip()
                root=it.split('.')[0].strip().lstrip('.')
                if root: out.append((root,i+1))
    return out
# same-file declarations from scan5
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
c=collections.Counter(); ex=collections.defaultdict(list)
for r in rows:
    f=r[4]; leaf=r[3]; dd,proj=project_of(f)
    imps=imports_in_file(f)
    ipkgs=set(p for p,_ in imps)
    absent_imp=[p for p in ipkgs if p in proj['deps'] and p not in present]
    # any import of leaf explicit or pkg?
    localdecl=[d for d in df.get(f,[]) if d[0]==leaf]
    tag=('loc' if localdecl else '')+('|aimp' if absent_imp else '')+('|anyimp' if ipkgs else '')+('|projdep' if (ipkgs & proj['deps']) else '')
    c[tag]+=1; ex[tag].append((r,absent_imp,ipkgs))
for k,v in c.most_common(): print(f"{v:5d} {k}")
print("=== sample with absent imports")
for r,ai,ip in ex.get('|aimp',[])[:20]:
    print(f"  {r[4].replace('julia/','',1)}:{r[5]} {r[3]} {ip} | {r[6][:60]}")
print("=== sample no import, no localdecl")
for k in c:
    if 'aimp' not in k and 'loc' not in k:
        print("GROUP",k,c[k])
        for r,ai,ip in ex[k][:25]:
            print(f"  {r[4].replace('julia/','',1)}:{r[5]} {r[3]} | {r[6][:70]}")
