"""TWO SUB-CLASSES, SEPARATED HONESTLY.
An earlier version of my instrument used a PREFIX test for "is the receiver a literal", which
counted `[a][0].m()` and `"x" + y.m()` as literal receivers. They are not. This splits:
  LITERAL   the literal is the WHOLE receiver (the analyzer's own jsLiteralReceiverBase predicate)
  EXPR      the receiver is a binary/assignment/function expression (the second fix's class)
and reports each independently, so neither number is inflated by the other's rows.
"""
import sqlite3, sys, re, json
exec(open("classify.py").read().split("c=sqlite3.connect")[0])
c=sqlite3.connect(f'file:{sys.argv[1]}?mode=ro',uri=True); c.row_factory=sqlite3.Row
def bucket(recv):
    if lit_base(recv) is not None: return "LITERAL"
    s=recv.strip()
    while s.startswith("(") and s.endswith(")"): s=s[1:-1].strip()
    if re.search(r"\|\||&&", s) or s.startswith("function"): return "EXPR"
    return None
st={}
for r in c.execute("""select r.target_external te, r.target_symbol_id tsid, r.metadata md, r.line_number ln, f.relative_path fp
   from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id join brain_file f on f.id=s.file_id
   where r.relationship_type='calls' and f.language='javascript'"""):
    md=json.loads(r["md"] or "{}"); ce=md.get("calleeExpression") or ""
    leaf=(r["te"] or "").split("\x00")[-1]
    if not ce.endswith("."+leaf): continue
    b=bucket(ce[:-(len(leaf)+1)])
    if b is None: continue
    d=st.setdefault(b,{"total":0,"claimed":0,"BOUND":0,"withdrawn":0,"free":0,"samples":[]})
    d["total"]+=1
    if md.get("externalReason")=="builtin-prototype-member": d["claimed"]+=1
    elif r["tsid"] is not None:
        d["BOUND"]+=1
        if len(d["samples"])<3:
            x=c.execute("select s.name,s.symbol_type,f.relative_path from brain_symbol s join brain_file f on f.id=s.file_id where s.id=?",(r["tsid"],)).fetchone()
            d["samples"].append(f"{ce[:38]!r} -> {x['name'] if x else '?'}@{x['relative_path'] if x else '?'}")
    elif md.get("javascriptUnresolvedReceiver") is True: d["withdrawn"]+=1
    else: d["free"]+=1
print(json.dumps(st,indent=1))
