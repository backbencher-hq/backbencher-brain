import json, os, re, sys, collections
ROOT="<corpus-root>/SampleApp/"
d=json.load(open('sample-big-current.json'))
SKIP={"node_modules",".git","build",".dart_tool",".next","dist","coverage",".gradle","Pods","__pycache__"}
CODE={".dart",".js",".mjs",".cjs",".ts",".tsx",".jsx",".py",".go",".rs",".rb",".java",".kt",".c",".h",".cc",".cpp",".hpp",".cs",".php",".swift",".m",".mm"}
files=[]
for base,dirs,fs in os.walk(ROOT):
    dirs[:]=[x for x in dirs if x not in SKIP]
    for f in fs:
        if os.path.splitext(f)[1].lower() in CODE:
            p=os.path.join(base,f)
            try:
                if os.path.getsize(p)<2_000_000: files.append(p)
            except: pass
text={}
for p in files:
    try: text[p]=open(p,encoding='utf8',errors='ignore').read().split("\n")
    except: pass
print("scanned",len(files),"code files",file=sys.stderr)
def is_comment(s):
    t=s.strip()
    return t.startswith("//") or t.startswith("///") or t.startswith("*") or t.startswith("/*") or t.startswith("#")
def framework_shape(rel):
    b=os.path.basename(rel)
    if b in ('page.tsx','page.jsx','page.ts','page.js','layout.tsx','layout.jsx','error.tsx','not-found.tsx','loading.tsx','template.tsx','global-error.tsx'): return 'nextjs-route-file'
    if b in ('route.ts','route.js','middleware.ts','middleware.js'): return 'nextjs-route-handler'
    if b.endswith('_test.dart') or '.test.' in b or '_test.py' in b or 'test/' in rel or '__tests__' in rel: return 'test-file'
    if b.endswith('.g.dart') or b.endswith('.freezed.dart') or b.endswith('.mocks.dart') or b.endswith('.pb.dart') or b.endswith('.gen.ts'): return 'generated'
    if rel.startswith('_dev/') or rel.startswith('tools/'): return 'dev-tool-script'
    return None
out=[]
for c in d:
    name=c.get('symbol'); rel=c['file']; line=c['line']; rule=c['rule']
    rec={"rule":rule,"file":rel,"line":line,"symbol":name,"verdict":None,"why":None,"site":None,"fw":framework_shape(rel)}
    if rule=='orphaned_file':
        stem=os.path.splitext(os.path.basename(rel))[0]
        if len(stem)<3 or stem in ('index','main','mod','README','page','layout'): rec.update(verdict="UNJUDGEABLE",why="generic stem"); out.append(rec); continue
        W=re.compile(r'(^|[^A-Za-z0-9_$])'+re.escape(stem)+r'([^A-Za-z0-9_$]|$)')
        hit=None
        for p,lines in text.items():
            if os.path.relpath(p,ROOT)==rel: continue
            for i,raw in enumerate(lines):
                if stem not in raw or is_comment(raw) or not W.search(raw): continue
                if re.search(r'(import|require|from|include|part|export)\b',raw):
                    hit={"file":os.path.relpath(p,ROOT),"line":i+1,"text":raw.strip()[:110]}; break
            if hit: break
        rec.update(verdict="REACHABLE" if hit else "DEAD", why="imported by name" if hit else "no importer names it", site=hit)
        out.append(rec); continue
    if not name: rec.update(verdict="UNJUDGEABLE"); out.append(rec); continue
    if name.startswith("operator"): rec.update(verdict="UNJUDGEABLE",why="operator spelling"); out.append(rec); continue
    W=re.compile(r'(^|[^A-Za-z0-9_$])'+re.escape(name)+r'([^A-Za-z0-9_$]|$)')
    hit=None
    for p,lines in text.items():
        for i,raw in enumerate(lines):
            if name not in raw or is_comment(raw) or not W.search(raw): continue
            if os.path.relpath(p,ROOT)==rel and abs((i+1)-line)<=2: continue
            hit={"file":os.path.relpath(p,ROOT),"line":i+1,"text":raw.strip()[:110]}; break
        if hit: break
    if hit: rec.update(verdict="FALSE-POSITIVE", why="mentioned in code", site=hit)
    else: rec.update(verdict="DEAD", why="no executable mention")
    out.append(rec)
print(json.dumps(dict(collections.Counter(r['verdict'] for r in out)),indent=1))
json.dump(out,open('precision-big-current.json','w'),indent=1)
for r in out:
    if r['verdict']=="FALSE-POSITIVE":
        print(f"FP {r['rule'][9:]:14} {str(r['symbol'])[:26]:28} fw={str(r['fw']):18} {r['site']['file']}:{r['site']['line']}")
