import sqlite3, json, re, collections, sys
DB=sys.argv[1] if len(sys.argv)>1 else "tmp/swift-lane16/brain.db"
con=sqlite3.connect(f"file:{DB}?mode=ro",uri=True); con.row_factory=sqlite3.Row
pid=con.execute("select project_id from brain_file limit 1").fetchone()[0]
def module_of(p):
    if not p: return "manifest"
    if p.startswith("Source/"): return "Alamofire"
    if p.startswith("Tests/"): return "AlamofireTests"
    if p.startswith("Example/"): return "Example"
    if p.startswith("watchOS Example/"): return "watchOSExample"
    return "manifest"
files={r['id']:r for r in con.execute("select id, relative_path, language from brain_file where project_id=?",(pid,))}
swift_files={fid for fid,f in files.items() if (f['language'] or '').lower()=='swift'}
# imports store
imports=collections.defaultdict(set)
for r in con.execute("select file_id, imported_name, import_path from brain_import where project_id=?",(pid,)):
    imports[r['file_id']].add(r['imported_name'] or r['import_path'])
# build module-scope declarations
syms=con.execute("""select s.id,s.name,s.symbol_type,s.line_start,s.line_end,s.visibility,s.source_text,s.file_id,f.relative_path
 from brain_symbol s join brain_file f on f.id=s.file_id where s.project_id=? and lower(f.language)='swift'""",(pid,)).fetchall()
def is_top(txt):
    return bool(txt) and not txt[:1].isspace() and not txt.lstrip().startswith(("//","/*","*","#if","#else","#endif"))
modnames=collections.defaultdict(list)
for s in syms:
    if s['symbol_type']=='extension': continue
    if 'docs/' in s['relative_path']: continue
    if not is_top(s['source_text'] or ''): continue
    modnames[(module_of(s['relative_path']), s['name'])].append(s)
def valid_visibility(target, src_path):
    sm,tm=module_of(src_path),module_of(target['relative_path'])
    vis=target['visibility'] or 'internal'
    if vis in ('private','fileprivate'): return False
    if sm!=tm:
        if vis not in ('public','open'): return False
        # need import of target module (store import)
        mods=imports.get(files_by_path.get(src_path),set())
        if tm not in mods and not (tm=='Alamofire' and 'Alamofire' in mods): return False
        return True
    return True
files_by_path={f['relative_path']:fid for fid,f in files.items()}
# rows
rows=con.execute("""select r.id,r.relationship_type rt,r.target_external leaf,r.line_number ln,r.target_symbol_id tid,
  sfs.relative_path sp, ss.line_start sl, ss.line_end se, ss.source_text stxt, json_extract(coalesce(r.metadata,'{}'),'$.bindingBasis') bb,
  t.id tid2, t.name tn, t.symbol_type tst, t.visibility tv, t.line_start tl, t.source_text ttxt, tf.relative_path tp
 from brain_relationship r join brain_symbol ss on ss.id=r.source_symbol_id join brain_file sfs on sfs.id=ss.file_id
 left join brain_symbol t on t.id=r.target_symbol_id left join brain_file tf on tf.id=t.file_id
 where r.project_id=? and lower(sfs.language)='swift' and (
   (r.target_symbol_id is null and json_extract(coalesce(r.metadata,'{}'),'$.bindingPolicy')='refused-r1-bare-leaf-unscoped')
   or json_extract(coalesce(r.metadata,'{}'),'$.bindingBasis')='swift-module-scope')""",(pid,)).fetchall()
def row_line(r):
    text=r['stxt'] or ''
    if not text or r['sl'] is None: return None
    ls=text.split('\n')
    idx=r['ln']-r['sl']
    return ls[idx] if 0<=idx<len(ls) else None
def occ_kind(line, leaf):
    if line is None: return None
    oc=[(line[m.start()-1] if m.start()>0 else ' ') for m in re.finditer(r'(?<![A-Za-z0-9_])'+re.escape(leaf)+r'(?![A-Za-z0-9_])', line)]
    if not oc: return 'no-occ'
    if all(x=='.' for x in oc): return 'all-qual'
    if any(x=='.' for x in oc): return 'mixed'
    return 'bare'
def in_file_decl(sp, leaf):
    fid=files_by_path.get(sp)
    return any(s['name']==leaf for s in syms if s['file_id']==fid)
KINDS={'instantiates':{'class','struct','enum','type','typealias'},'calls':{'function','method','constructor'},
       'uses':None,'implements':None,'extends':None,'overrides':None}
c=collections.Counter(); prov=[]; withdraw=[]
for r in rows:
    if r['tid'] is not None and r['bb']=='swift-module-scope':
        # evaluate soundness
        ttxt=r['ttxt'] or ''
        top=is_top(ttxt)
        line=row_line(r); q=occ_kind(line, r['leaf'] or '')
        vis_ok=valid_visibility({'relative_path':r['tp'],'visibility':r['tv']}, r['sp'])
        kind=KINDS.get(r['rt'])
        kind_ok = kind is None or r['tst'] in kind
        if top and vis_ok and kind_ok and q in ('bare','no-occ') :
            c['KEEP: module-scope sound']+=1
        else:
            why=[]
            if not top: why.append('nested-target')
            if q in ('all-qual','mixed'): why.append('member-access-'+q)
            if not vis_ok: why.append('module-visibility-invalid')
            if not kind_ok: why.append('kind-mismatch')
            if q is None: why.append('no-source-line')
            c['WITHDRAW: '+','.join(why)]+=1
            withdraw.append((r, why))
        continue
    # unbound r1
    if r['rt']=='decorates': c['unbound/decorates-attribute']+=1; continue
    leaf=r['leaf'] or ''
    mod=module_of(r['sp'])
    # unique visible top-level declaration in scope modules
    cands=[]
    scopes={mod}
    # tests/examples can see Alamofire if imported
    if mod!='Alamofire' and mod!='manifest':
        fid=files_by_path.get(r['sp'])
        if 'Alamofire' in imports.get(fid,set()): scopes.add('Alamofire')
    for m in scopes:
        for s in modnames.get((m,leaf),[]):
            # cross-module visibility
            vis=s['visibility'] or 'internal'
            if m!=mod:
                if vis not in ('public','open'): continue
            elif vis in ('private','fileprivate'): continue
            cands.append(s)
    # dedupe by id
    uniq={s['id']:s for s in cands}; cands=list(uniq.values())
    if len(cands)==0: c['unbound/no-visible-top-level']+=1; continue
    if len(cands)>1: c['unbound/ambiguous']+=1; continue
    t=cands[0]
    line=row_line(r); q=occ_kind(line, leaf)
    if q is None: c['unbound/no-source-line']+=1; continue
    if q=='no-occ': c['unbound/not-on-line']+=1; continue
    if q=='all-qual': c['unbound/all-qualified']+=1; continue
    if q=='mixed': c['unbound/mixed']+=1; continue
    if in_file_decl(r['sp'], leaf): c['unbound/shadow']+=1; continue
    kind=KINDS.get(r['rt'])
    if kind and t['symbol_type'] not in kind: c['unbound/kind-mismatch']+=1; continue
    c['unbound/PROVABLE']+=1; prov.append((r,t))
print('population rows:',len(rows))
for k,v in c.most_common(): print(f"  {v:5d}  {k}")
print('provable:',len(prov),'withdraw:',len(withdraw))
print('prov by kind:',collections.Counter(r['rt'] for r,t in prov))
print('withdraw by kind:',collections.Counter(r['rt'] for r,why in withdraw))
json.dump({'prov':[(r['id'],r['rt'],r['leaf'],r['sp'],r['ln'],t['id'],t['name'],t['symbol_type'],t['relative_path'],t['line_start']) for r,t in prov],
           'withdraw':[(r['id'],r['rt'],r['leaf'],r['sp'],why) for r,why in withdraw]},open('tmp/swift-lane16/narrow_store.json','w'),indent=1)

# NOTE (2026-12-16): this file is the earlier candidate-scan prototype kept for provenance. Its
# `withdraw` list is 3,520 because it marks no-source-line rows WITHDRAW while the shipped r12
# pass (`src/ast/swift-module-scope-r12.ts`) KEEPS 19 of them (instantiates with a class/struct
# target and occShape none: TemporaryDirectory 4, Protected 6, Endpoint 3, Networking 2, others 4);
# 3,520 - 19 = 3,501, the number the pass reports and the page quotes. The pass is authoritative;
# the shipped pass also clears r1 premiseMismatch on bound/re-disposed rows and sets is_cross_file
# from the source/target files, which this prototype does not model.
