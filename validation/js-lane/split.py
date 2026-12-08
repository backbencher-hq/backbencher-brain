"""THE BARE-vs-MEMBER CALL SPLIT, with the campaign's canonical definition of unresolved.
An earlier ad-hoc version of this script counted BINDING CLAIMS as unresolved (a binding claim is
`<source>\\0<name>`, verified by its spelling — never a gap). This one states the four buckets so
they sum to the total, and prints the receipt.
"""
import sqlite3, sys, json
c=sqlite3.connect(f'file:{sys.argv[1]}?mode=ro',uri=True); c.row_factory=sqlite3.Row
b={"bare":{"n":0,"resolved":0,"external":0,"binding":0,"unresolved":0},
   "member":{"n":0,"resolved":0,"external":0,"binding":0,"unresolved":0},
   "nocall":0}
for r in c.execute("select metadata md, target_symbol_id tsid, target_external te from brain_relationship where relationship_type='calls'"):
    md=json.loads(r['md'] or '{}'); ce=md.get('calleeExpression')
    if not ce: b["nocall"]+=1; continue
    k="member" if '.' in ce else "bare"
    d=b[k]; d["n"]+=1
    if r['tsid'] is not None: d["resolved"]+=1
    elif md.get('isExternalTarget') is True: d["external"]+=1
    elif "\x00" in (r['te'] or ""): d["binding"]+=1
    else: d["unresolved"]+=1
tot=sum(d["n"] for d in b.values() if isinstance(d,dict))
print(f"{sys.argv[2]:9} total calls={tot} (nocall={b['nocall']})")
for k in ("bare","member"):
    d=b[k]
    assert d["n"]==d["resolved"]+d["external"]+d["binding"]+d["unresolved"], "RECEIPT FAILED"
    print(f"  {k:6s} n={d['n']:6d}  resolved={d['resolved']:6d} external={d['external']:5d} "
          f"binding={d['binding']:6d} UNRESOLVED={d['unresolved']:6d} ({100*d['unresolved']/(d['n'] or 1):5.1f}%)")
