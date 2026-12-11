"""STEP 1: classify ALL 3,639 WRONG java rows by mechanism.

Verdict comes from the JAVAC ORACLE (constant-pool refs), never from brain_symbol.
brain_symbol supplies only the CLAIM (what the store bound) and source text for the receiver.
"""
import sqlite3, json, collections, os, re, sys

DB='.tmp-java-lane/jd2/before.db'
WRONG='.tmp-java-lane/jd2/wrong_rows.json'
CORPUS='.corpus2/guava'

def fqn(rel):
    if not rel: return None
    s=rel[:-5] if rel.endswith('.java') else rel
    p=s.split('/')
    try: i=len(p)-1-p[::-1].index('com')
    except ValueError: return None
    return '.'.join(p[i:])

rows=json.load(open(WRONG))
c=sqlite3.connect('file:%s?mode=ro'%DB,uri=True,timeout=900); c.row_factory=sqlite3.Row

# file -> source lines cache
_lc={}
def lines_of(rel):
    if rel not in _lc:
        try: _lc[rel]=open(os.path.join(CORPUS,rel),encoding='utf-8',errors='replace').read().split('\n')
        except Exception: _lc[rel]=[]
    return _lc[rel]

# imports per file (from brain_relationship imports is store-derived; read source instead = oracle-side)
_imp={}
def imports_of(rel):
    if rel in _imp: return _imp[rel]
    L=lines_of(rel); out={}
    for ln in L[:200]:
        m=re.match(r'\s*import\s+(static\s+)?([\w.]+(?:\.\*)?)\s*;', ln)
        if m: out[m.group(2)]=(m.group(1) is not None)
    _imp[rel]=out
    return out

def receiver_of(L_lns, ln, nm):
    if not (0 < ln <= len(L_lns)): return None, False
    line=L_lns[ln-1]; idx=line.find(nm)
    if idx<0: return None, False
    pre=line[:idx].rstrip()
    if not pre.endswith('.'): return '', False
    recv=pre[:-1].rstrip()
    if recv:
        m=re.search(r'([A-Za-z_$][A-Za-z0-9_$]*(?:\s*\([^()]*\))?(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*)$', recv)
        return (m.group(1) if m else recv[-40:]).strip(), False
    j=ln-2
    while j>=0 and j>=ln-15:
        prev=L_lns[j].strip()
        if prev and not prev.startswith('.') and not prev.endswith(';'):
            prev=prev.rstrip('.').rstrip()
            m=re.search(r'([A-Za-z_$][A-Za-z0-9_$]*(?:\s*\([^()]*\))?(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*)$', prev)
            if m: return m.group(1).strip(), True
        j-=1
    return None, True

# symbol id -> (files, exists)
def file_type_names(rel):
    """top-level + nested type FQNs declared in this file (from source, oracle-side)."""
    if rel in _ftn: return _ftn[rel]
    out=set()
    for ln in lines_of(rel):
        for m in re.finditer(r'\b(?:class|interface|enum|record)\s+([A-Z][A-Za-z0-9_$]*)', ln):
            out.add(m.group(1))
    _ftn[rel]=out
    return out
_ftn={}

# javac owners -> classify origin
PROJ_FQN={}
for r in c.execute("select distinct relative_path from brain_file where language='java'"):
    f=fqn(r['relative_path'])
    if f: PROJ_FQN[f]=r['relative_path']

def owner_origin(owner, src_rel):
    """Where does the javac-claimed owner live, relative to the calling file?"""
    if owner.startswith('java.') or owner.startswith('javax.') or owner.startswith('sun.') or owner.startswith('jdk.'):
        return 'jdk'
    base=owner.split('$')[0]
    p=PROJ_FQN.get(base)
    if p is None:
        # try by simple name in java.lang
        return 'external'
    if p==src_rel: return 'same-file'
    # nested class of a type in same file
    if p.rsplit('/',1)[0]==src_rel.rsplit('/',1)[0]:
        return 'same-package'
    return 'other-project-file'

shape=collections.defaultdict(list)
for r in rows:
    sf=r['sf']; t=r['t']; nm=r['tn']
    own=r['owners'][0] if r['owners'] else None
    src_tf=fqn(r['tf']) or ''
    origin=owner_origin(own,sf) if own else 'unknown'
    recv,fluent=receiver_of(lines_of(sf), r['ln'], nm)

    # ---- mechanism classification ----
    same_file_binding = (r['tf']==sf)
    if recv=='super':
        mech='super.-receiver'
    elif recv=='this':
        mech='this.-receiver'
    elif recv is not None and recv and re.fullmatch(r'[A-Z][A-Za-z0-9_$]*', recv):
        mech='static-type-receiver Foo.bar()'
    elif fluent:
        mech='fluent-chain (receiver earlier line)'
    elif recv is not None and '(' in recv:
        mech='method-call-chain a.b()'
    elif recv is not None and '.' in recv:
        mech='dotted-chain a.b'
    elif recv is not None and recv and re.fullmatch(r'[a-z_$][A-Za-z0-9_$]*', recv):
        mech='simple-local/param/field receiver'
    elif recv=='':
        mech='unqualified call (no receiver)'
    else:
        mech='receiver-not-recoverable'

    bucket=(mech, 'same-file-binding' if same_file_binding else 'cross-file-binding', origin)
    shape[bucket].append(dict(r, recv=recv, own=own, origin=origin))

# aggregate
agg=collections.Counter()
for k,v in shape.items(): agg[k]+=len(v)
print("MECHANISM x BINDING-PLACEMENT x ORACLE-OWNER-ORIGIN")
print("="*100)
by_mech=collections.Counter()
for (mech,bind,orig),v in agg.items(): by_mech[mech]+=v
for mech,tot in by_mech.most_common():
    print(f"\n## {mech}  --  {tot} rows ({100*tot/len(rows):.1f}%)")
    sub=[(k,v) for k,v in agg.items() if k[0]==mech]
    for (m,bind,orig),v in sorted(sub,key=lambda x:-x[1]):
        print(f"     {bind:20s} oracle-owner={orig:20s} {v:5d}")
json.dump({f"{k[0]}||{k[1]}||{k[2]}":[x['rid'] for x in v] for k,v in shape.items()},
          open('.tmp-java-lane/jd2/mechanism_index.json','w'))
json.dump({f"{k[0]}||{k[1]}||{k[2]}":v[:5] for k,v in shape.items()},
          open('.tmp-java-lane/jd2/mechanism_examples.json','w'))
print("\nwrote mechanism_index.json / mechanism_examples.json")
