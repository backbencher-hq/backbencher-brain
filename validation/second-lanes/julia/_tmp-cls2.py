import pickle,json,collections,sqlite3,os,re
stage='.tmp-julia-stage'
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
s_store=collections.defaultdict(list)
for name,qn,st,path,ln in db.execute("select s.name,s.qualified_name,s.symbol_type,f.relative_path,s.line_start from brain_symbol s join brain_file f on f.id=s.file_id where f.language='julia'"):
    s_store[name].append((qn,st,path,ln))
vocab=json.load(open('validation/second-lanes/julia/_tmp-cvocab.json'))
allv=set().union(*[set(x) for x in vocab.values()])
gen=json.load(open('validation/second-lanes/julia/_tmp-gen3.json'))
imp=json.load(open('validation/second-lanes/julia/_tmp-explicit-imports.json'))
projs=json.load(open('validation/second-lanes/julia/_tmp-projects.json'))
def repo(f): return f.split('/',1)[0]
present=set()
for rel in projs:
    txt=open(os.path.join(stage,rel),encoding='utf-8',errors='ignore').read()
    m=re.search(r'^\s*name\s*=\s*"([^"]+)"',txt,re.M)
    if m: present.add(m.group(1))
present.update(['Base','Core','Compiler','JuliaSyntax','JuliaLowering','Random','REPL','InteractiveUtils','Dates','LibGit2','Artifacts','Base64','CRC32c','FileWatching','Future','Logging','Markdown','Mmap','Printf','Profile','Serialization','SharedArrays','Sockets','SuiteSparse_jll','Test','TOML','Unicode','UUIDs'])
for d in os.listdir(stage): present.add(d.replace('.jl',''))
for d in os.listdir(os.path.join(stage,'julia','stdlib')): present.add(d); present.add(d.replace('_jll',''))
anydecl=collections.defaultdict(list)
for k,v in df.items():
    for x in v: anydecl[x[0]].append((k,x[1],x[2],x[3]))
# project deps
def parse_project(path):
    out={'deps':set(),'extras':set(),'weakdeps':set()}
    sec=None
    try: txt=open(path,encoding='utf-8',errors='ignore').read()
    except: return out
    for l in txt.split('\n'):
        s=l.strip()
        if s.startswith('[') and s.endswith(']'):
            sec=s[1:-1].strip().lower(); continue
        if sec in ('deps','extras','weakdeps') and '=' in s:
            k=s.split('=',1)[0].strip()
            if not k or not (k[0].isalpha() or k[0]=='_'): continue
            out[sec].add(k)
            if sec=='extras': out['deps'].add(k)
        if sec=='targets' and '=' in s:
            v=s.split('=',1)[1]
            for tok in v.replace('[',' ').replace(']',' ').replace(',',' ').replace('"',' ').split():
                if tok not in ('deps','extras','weakdeps'): out['deps'].add(tok)
    return out
projcache={}
def project_of(rel):
    d=os.path.dirname(rel)
    while True:
        p=os.path.join(stage,d,'Project.toml') if d else os.path.join(stage,'Project.toml')
        if os.path.exists(p):
            if p not in projcache: projcache[p]=parse_project(p)
            return d, projcache[p]
        if not d: return '', {'deps':set(),'extras':set(),'weakdeps':set()}
        d=os.path.dirname(d)
# imports per file: explicit leaf->pkg ; files using pkg
imp_by_file=collections.defaultdict(dict)
for nm,lst in imp['explicit'].items():
    for e in lst: imp_by_file[e['file']].setdefault(nm,[]).append(e)
pkg_by_file=collections.defaultdict(set)
for pkg,lst in imp['pkgImports'].items():
    for e in lst: pkg_by_file[e['file']].add(pkg)
# qualified root presence of declaration in corpus: check store names qualified
def where_bound(r):
    f=r[4]; ln=int(r[5]); leaf=r[3]; lines=fl.get(f,[])
    # look back up to 12 lines for 'where', allowing multiline
    window=' '.join(lines[max(0,ln-14):ln])
    i=window.find('where')
    while i>=0:
        j=window.find('{',i)
        if j>=0:
            k=window.find('}',j)
            if k>0:
                for part in window[j+1:k].split(','):
                    nm=part.strip().split('<')[0].strip()
                    if nm==leaf: return True
        else:
            # where T (single variable)
            tok=''
            p=i+5
            while p<len(window) and window[p] in ' \t': p+=1
            q=p
            while q<len(window) and (window[q].isalnum() or window[q] in '_'): q+=1
            if window[p:q]==leaf: return True
        i=window.find('where',i+1)
    return False
def loop_var(r):
    f=r[4]; ln=int(r[5]); leaf=r[3]; lines=fl.get(f,[])
    window=' '.join(lines[max(0,ln-8):ln+1])
    # for leaf in ... or for (.., leaf, ..) in ...
    for pat in ('for '+leaf+' in','for '+leaf+'=','for ('+leaf+',','for ('+leaf+')'):
        if pat in window: return True
    return False
c=collections.Counter(); res=[]; out=[]
for r in rows:
    f=r[4]; leaf=r[3]; tgt=r[2]; ln=int(r[5]); kind=r[1]
    lines=fl.get(f,[]); src=lines[ln-1] if 0<ln<=len(lines) else ''
    if f.endswith('_ir.jl'):
        cause='julia-ir-fixture'
    elif kind=='decorates':
        cause='julia-macro-decorator-absent'
    elif kind=='exports':
        if leaf in allv: cause='julia-export-runtime-name'
        elif leaf in gen and any(repo(x[0])==repo(f) for x in gen[leaf]): cause='julia-export-generated-name'
        elif any(d[0]==f and d[2]=='assign' for d in df.get(f,[])): cause='julia-export-same-file-assign'
        elif leaf in anydecl: cause='julia-export-declared-elsewhere'
        else: cause='julia-export-undeclared'
    elif leaf in allv and tgt.startswith('I.') and any('const I = Core.Intrinsics' in l for l in lines[:20]):
        cause='julia-runtime-alias-qualified'
    elif leaf in allv and (('.' not in tgt) or tgt.rsplit('.',1)[0] in {'Core','Base','Intrinsics','Core.Intrinsics','Core.Compiler','Base.CoreLogging'}):
        cause='julia-runtime-name'
    elif leaf in gen and any(repo(x[0])==repo(f) for x in gen[leaf]):
        cause='julia-eval-generated-name'
    elif any(d[0]==leaf for d in df.get(f,[])):
        ds=[d for d in df[f] if d[0]==leaf][0]
        if leaf=='this': cause='julia-denylist-name'
        elif ds[2]=='assign': cause='julia-same-file-assignment'
        elif ds[2]=='kw:function': cause='julia-qualified-extension' if '.' in ds[3] or 'function' in ds[3] else 'julia-same-file-decl'
        elif ds[2] in ('short',): cause='julia-same-file-short-decl'
        elif ds[2]=='kw:global': cause='julia-global-no-definition'
        else: cause='julia-same-file-decl:'+ds[2]
    elif where_bound(r): cause='julia-type-parameter'
    elif loop_var(r): cause='julia-loop-variable'
    else:
        # qualified?
        if '.' in tgt:
            root=tgt.split('.')[0]
            d,proj=project_of(f)
            if root in proj['deps'] and root not in present:
                cause='julia-absent-dependency-qualified'
            elif root in present:
                # is target/leaf declared in corpus/store under that root?
                if tgt in [x[0] for x in s_store.get(leaf,[])] or (leaf in s_store):
                    cause='julia-qualified-declared-unbound'
                elif leaf in anydecl:
                    cause='julia-qualified-leaf-declared-elsewhere'
                else:
                    cause='julia-qualified-symbol-undeclared'
            else:
                cause='julia-qualified-unknown-root'
        else:
            d,proj=project_of(f)
            e=imp_by_file.get(f,{}).get(leaf)
            if e:
                pkg=e[0]['pkg'].split('.')[0]
                if pkg not in present: cause='julia-explicit-import-absent-package'
                else: cause='julia-explicit-import-present-package'
            elif leaf in anydecl:
                cause='julia-bare-declared-elsewhere'
            else:
                cause='julia-bare-undeclared-corpus'
    c[cause]+=1
    out.append([r,cause])
for k,v in c.most_common(): print(f"{v:5d} {k}")
json.dump(out, open('validation/second-lanes/julia/_tmp-cls2.json','w'), ensure_ascii=False)
