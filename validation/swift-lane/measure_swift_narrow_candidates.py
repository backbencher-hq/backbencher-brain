import sqlite3, os, re, collections, json, sys
DB=sys.argv[1] if len(sys.argv)>1 else "tmp/swift-lane16/brain.db"
CORP=".corpus3/swift-alamofire"
db=sqlite3.connect(f"file:{DB}?mode=ro",uri=True); db.row_factory=sqlite3.Row
pid=db.execute("SELECT project_id FROM brain_file LIMIT 1").fetchone()[0]
cache={}
def L(p):
    if p not in cache:
        try: cache[p]=open(os.path.join(CORP,p),encoding="utf-8",errors="replace").read().splitlines()
        except OSError: cache[p]=[]
    return cache[p]
def module_of(p):
    if p.startswith("Source/"): return "Alamofire"
    if p.startswith("Tests/"): return "AlamofireTests"
    if p.startswith("Example/"): return "Example"
    if p.startswith("watchOS Example/"): return "watchOSExample"
    return "manifest"
def imports_of(p):
    out=set(); testable=set()
    for t in L(p):
        m=re.match(r'\s*(@testable\s+)?import\s+([A-Za-z_][\w.]*)', t)
        if m:
            mod=m.group(2).split('.')[0]; out.add(mod)
            if m.group(1): testable.add(mod)
    return out,testable
MODS = r'(?:open|public|internal|fileprivate|private|final|static|override|mutating|nonmutating|convenience|required|lazy|weak|unowned|indirect|dynamic|nonisolated|actor)'
KW = r'(class|struct|enum|protocol|func|var|let|typealias|actor|case|subscript)'
def decl_matches(txt, name):
    if not txt or txt[:1].isspace() or txt.lstrip().startswith(("//","/*","*")): return False
    m=re.match(r'^\s*(?:@[\w]+(?:\([^)]*\))?\s+)*(?:'+MODS+r'\s+)*', txt)
    rest=txt[m.end():] if m else txt
    return bool(re.match(KW+r'\s+(?:<[^>]*>\s*)?'+re.escape(name)+r'\b', rest))
syms=db.execute("""SELECT s.id, s.name, s.symbol_type, s.line_start, s.visibility, s.owner_symbol_id, f.relative_path
 FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
 WHERE s.project_id=? AND lower(f.language)='swift' AND s.symbol_type<>'extension'
   AND s.name IS NOT NULL AND s.name<>''""",(pid,)).fetchall()
top=collections.defaultdict(list); decls_in_file=collections.defaultdict(set)
for s in syms:
    p=s["relative_path"]
    if "docs/" in p: continue
    ls=L(p); ln=s["line_start"]; txt=ls[ln-1] if ln and 0<ln<=len(ls) else ""
    mod=module_of(p)
    decls_in_file[(mod,p,s["name"])].add(s["symbol_type"])
    if s["symbol_type"] in ("property","enum_member") and s["owner_symbol_id"] is not None: continue
    if decl_matches(txt, s["name"]):
        top[(mod,s["name"])].append(dict(id=s["id"],path=p,line=ln,st=s["symbol_type"],vis=s["visibility"] or "internal"))
def scope_for(p):
    mod=module_of(p)
    if mod=="Alamofire": return {"Alamofire"}
    imp=imports_of(p)[0]
    if mod=="AlamofireTests": return {"AlamofireTests"} | ({"Alamofire"} if "Alamofire" in imp else set())
    if mod in ("Example","watchOSExample"): return {mod} | ({"Alamofire"} if "Alamofire" in imp else set())
    return {mod}
rows=db.execute("""SELECT r.id, r.relationship_type rt, r.target_external leaf, r.line_number ln, f.relative_path sp,
  r.target_symbol_id tid, json_extract(coalesce(r.metadata,'{}'),'$.bindingBasis') bb
 FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file f ON f.id=ss.file_id
 WHERE r.project_id=? AND lower(f.language)='swift' AND (
   (r.target_symbol_id IS NULL AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingPolicy')='refused-r1-bare-leaf-unscoped')
   OR json_extract(COALESCE(r.metadata,'{}'),'$.bindingBasis')='swift-module-scope')""",(pid,)).fetchall()
print('population rows:',len(rows), 'r1-unbound:',sum(1 for r in rows if r['tid'] is None and r['bb']!='swift-module-scope'),'module-scope basis:',sum(1 for r in rows if r['bb']=='swift-module-scope' and r['tid'] is not None))
def occs(txt, leaf):
    return [(txt[m.start()-1] if m.start()>0 else ' ') for m in re.finditer(r'(?<![A-Za-z0-9_])'+re.escape(leaf)+r'(?![A-Za-z0-9_])', txt)]
cat=collections.Counter(); cand=[]
for r in rows:
    leaf=r["leaf"] or ""; rt=r["rt"]; sp=r["sp"]; ln=r["ln"]
    if r['bb']=='swift-module-scope' and r['tid'] is None: cat['excluded: module-scope basis but unbound']+=1; continue
    if rt=="decorates": cat["decorates_attribute"]+=1; continue
    if not leaf: cat['no leaf']+=1; continue
    mods=scope_for(sp); cands=[]; seen=set()
    for m in mods:
        for c in top.get((m,leaf),[]):
            if m!=module_of(sp) and c["vis"] not in ("public","open"): continue
            if c["id"] not in seen: seen.add(c["id"]); cands.append(c)
    if not cands: cat["no visible top-level decl"]+=1; continue
    if len(cands)>1: cat["ambiguous: >1 visible top-level decl"]+=1; continue
    c=cands[0]
    if c["vis"] in ("private","fileprivate"): cat["visible decl private/fileprivate"]+=1; continue
    ls=L(sp); txt=ls[ln-1] if ln and 0<ln<=len(ls) else ""
    oc=occs(txt,leaf)
    if not oc: cat["leaf not on row's line"]+=1; continue
    if all(o=='.' for o in oc): cat["ALL occurrences qualified"]+=1; continue
    if any(o=='.' for o in oc): cat["MIXED bare+qualified"]+=1; continue
    if (module_of(sp), sp, leaf) in decls_in_file: cat["source file declares name (shadow)"]+=1; continue
    # kind compatibility
    k_ok=True
    if rt=='instantiates' and c['st'] not in ('class','struct','enum','type','typealias','extension'): k_ok=False
    if rt=='calls' and c['st'] not in ('function','method','constructor','property'): k_ok=False
    if not k_ok: cat[f'kind mismatch {rt}->{c["st"]}']+=1; continue
    cat['PROVABLE']+=1; cand.append((rt,leaf,sp,ln,c['id'],c['path'],c['line'],c['st'],c['vis']))
print('categories:')
for k,v in cat.most_common(): print(f"  {v:6d}  {k}")
print('provable total:',len(cand))
print('by kind:',collections.Counter(x[0] for x in cand))
print('by target:',collections.Counter((x[1],x[5],x[6]) for x in cand).most_common(20))
print('by module pair:',collections.Counter((module_of(x[2]),module_of(x[5])) for x in cand))
json.dump(cand,open('tmp/swift-lane16/candidates_all.json','w'),indent=1)
