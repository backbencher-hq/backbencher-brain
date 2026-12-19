import json,collections,os,re,pickle,sqlite3
stage='.tmp-julia-stage'
d=json.load(open('validation/second-lanes/julia/_tmp-cls2.json'))
rows=[r for r,c in d if c in ('julia-qualified-unknown-root','julia-qualified-symbol-undeclared','julia-qualified-leaf-declared-elsewhere')]
# corpus module names from source (lines beginning module/baremodule, also inside strings? plain)
modnames=set(); modfiles=collections.defaultdict(list)
for root in os.listdir(stage):
    for dp,dn,fn in os.walk(os.path.join(stage,root)):
        dn[:]=[x for x in dn if x!='.git']
        for f in fn:
            if not f.endswith('.jl'): continue
            p=os.path.join(dp,f); rel=p[len(stage)+1:]
            try: txt=open(p,encoding='utf-8',errors='ignore').read()
            except: continue
            for i,l in enumerate(txt.split('\n')):
                s=l.strip()
                if s.startswith('module ') or s.startswith('baremodule '):
                    nm=s.split()[1].split('(')[0].strip()
                    if nm and nm[0].isalpha() or (nm and ord(nm[0])>127):
                        modnames.add(nm); modfiles[nm].append((rel,i+1))
print("modules",len(modnames))
# store declarations
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
store_mods=set()
store_names=collections.defaultdict(list)
for name,qn,st,path,ln in db.execute("select s.name,s.qualified_name,s.symbol_type,f.relative_path,s.line_start from brain_symbol s join brain_file f on f.id=s.file_id where f.language='julia'"):
    store_names[name].append((qn,st,path,ln))
    if st=='module': store_mods.add(name); store_mods.add(qn)
# local decl by file from scan5
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
# project deps / present from previous approach
import importlib.util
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
c=collections.Counter(); examples=collections.defaultdict(list)
for r in rows:
    f=r[4]; t=r[2]; leaf=r[3]; root=t.split('.')[0]; dd,proj=project_of(f)
    # local decl in file
    loc=[x for x in df.get(f,[]) if x[0]==root]
    local_root=bool(loc)
    ismod=root in modnames or root in store_mods
    isdep=root in proj['deps'] and root not in present
    ispresent=root in present
    # is target declared in store qn (any suffix match?)
    exact=any(x[0]==t for x in store_names.get(leaf,[]))
    suffix=any(x[0].endswith('.'+t) for x in store_names.get(leaf,[]))
    k=(root, local_root, ismod, isdep, ispresent, exact, suffix)
    tags=('local' if local_root else '')+('|mod' if ismod else '')+('|dep' if isdep else '')+('|present' if ispresent else '')+('|exact' if exact else '')+('|suffix' if suffix else '')
    c[tags]+=1
    examples[tags].append(r)
for k,v in c.most_common(): print(f"{v:5d} {k}")
print("=== examples local root (qualified member of value)")
for r in (examples.get('local',[])+examples.get('local|mod',[])+examples.get('local|present',[])+examples.get('local|dep',[]))[:25]:
    print("  ",r[4].replace('julia/','',1),r[5],r[2],"|",r[6][:70])
print("=== examples mod but not local, not exact, no suffix")
for tags,ex in examples.items():
    if 'mod' in tags and not 'local' in tags and 'exact' not in tags and 'suffix' not in tags:
        print("GROUP",tags,len(ex))
        for r in ex[:8]: print("  ",r[4].replace('julia/','',1),r[5],r[2],"|",r[6][:70])
print("=== examples not mod, not local, not dep, present")
for tags,ex in examples.items():
    if 'mod' not in tags and 'local' not in tags and 'dep' not in tags and ('present' in tags or 'exact' in tags or 'suffix' in tags):
        print("GROUP",tags,len(ex))
        for r in ex[:8]: print("  ",r[4].replace('julia/','',1),r[5],r[2],"|",r[6][:70])
print("=== neither")
for tags,ex in examples.items():
    if not ('mod' in tags or 'local' in tags or 'dep' in tags or 'present' in tags or 'exact' in tags or 'suffix' in tags):
        print("GROUP",tags,len(ex))
        for r in ex[:30]: print("  ",r[4].replace('julia/','',1),r[5],r[2],"|",r[6][:70])
