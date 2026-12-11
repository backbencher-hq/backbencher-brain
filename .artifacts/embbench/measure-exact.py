import sqlite3,glob,re
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True); c.execute("PRAGMA query_only=1")
STRUCT={'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA={'property','constant','variable','enum_member','field'}
rows=c.execute("""SELECT s.id,s.name,s.qualified_name,s.symbol_type,lower(coalesce(f.language,'')),s.docstring,s.source_text
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id""").fetchall()

def sq_trim(x):  # SQLite trim(): only spaces, both ends
    return x.strip(' ') if x is not None else ''
def sql_v1(r,n=300):
    # exact replica of .artifacts/embbench/coverage-variants.py V1 (no whitespace collapse)
    _,name,qn,kind,lang,doc,src=r
    kind=(kind or ''); lang=(lang or '')
    if lang in STRUCT: t=name
    elif kind in DATA: t=(name or '')+' '+(doc or '')
    else: t=(name or '')+' '+(doc or '')+' '+(src or '')[:n]
    return sq_trim(t)
def legacy_literal(r):  # exact replica of the CURRENT code at parallel-indexer.ts:3336
    _,name,qn,kind,lang,doc,src=r
    base = src if src else ' '.join(x for x in [name,qn,doc] if x)
    return base[:4000]
def legacy_sqlA(r):  # replica of coverage-variants.py variant A
    _,name,qn,kind,lang,doc,src=r
    return src if (src not in (None,'')) else name
def collapse(t): return re.sub(r'\s+',' ',t).strip()
def policy(r,n=300):  # the implementation I will write
    _,name,qn,kind,lang,doc,src=r
    kind=(kind or '').strip().lower(); lang=(lang or '').strip().lower()
    nm=collapse((name or ''))
    text = nm if lang in STRUCT else (f"{nm} {collapse(doc or '')}" if kind in DATA else f"{nm} {collapse(doc or '')} {collapse((src or '')[:n])}")
    text=collapse(text)
    if not text:
        text = collapse(qn or '') or kind or 'symbol'
    return text

def stats(label,builder):
    texts=[builder(r) for r in rows]
    empty=sum(1 for t in texts if not t.strip())
    miss=0
    for r,t in zip(rows,texts):
        probe=collapse(r[1] or '') or (r[1] or '')
        if probe and probe not in t: miss+=1
    d=set(texts); chars=sum(len(t) for t in texts); dchars=sum(len(t) for t in d)
    print(f"{label:24} rows={len(texts):>7,} empty={empty} namemiss={miss} distinct={len(d):>7,} chars={chars:>11,} chars_distinct={dchars:>11,}")
    for ratio in (0.255,):
        print(f"    ratio {ratio}: tokens_all={chars*ratio/1e6:6.2f}M  tokens_distinct={dchars*ratio/1e6:6.2f}M")
    return len(d),dchars
print("=== BEFORE (both definitions) ===")
a=stats("legacy: literal code",legacy_literal)
b=stats("legacy: variant A SQL",legacy_sqlA)
print("=== TARGET (committed V1, no collapse) ===")
v=stats("V1 measured",sql_v1)
print("=== AFTER (implementation, w/ collapse) ===")
p=stats("policy v1",policy)
print()
print(f"V1 committed target     : distinct {v[0]:,}  tok_distinct {v[1]*0.255/1e6:.2f}M")
print(f"my implementation       : distinct {p[0]:,}  tok_distinct {p[1]*0.255/1e6:.2f}M")
print(f"ratio after/before(code): {b[1]*0.255/ (p[1]*0.255):.2f}x (distinct-text tokens)")
