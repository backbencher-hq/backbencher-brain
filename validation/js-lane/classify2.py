"""FULL-POPULATION literal/expression-receiver classifier.
THE BUG THIS FIXES: the previous version joined brain_symbol/brain_file on source_symbol_id, so it
silently examined only the ATTRIBUTED rows (13% of a JS store — 13,423 of 103,424 on moment). A row
whose SOURCE is NULL is still a real edge the store holds. This version reads EVERY relationship row
and uses the analyzer's own jsLiteralReceiverBase predicate.
"""
import sqlite3, sys, re, json
def strip_outer(s):
    for _ in range(16):
        if not s.startswith("("): return s
        depth=0; q=None; end=None
        for i,ch in enumerate(s):
            if q:
                if ch=="\\": continue
                if ch==q: q=None
                continue
            if ch in "\"'`": q=ch; continue
            if ch=="(": depth+=1
            elif ch==")":
                depth-=1
                if depth==0: end=i; break
        if end != len(s)-1: return s
        s=s[1:-1].strip()
        if not s: return s
    return s
def bracket_ends(s):
    o=s[0]; cl={"[" :"]", "{":"}"}.get(o)
    if not cl: return False
    depth=0; q=None
    for i,ch in enumerate(s):
        if q:
            if ch=="\\": continue
            if ch==q: q=None
            continue
        if ch in "\"'`": q=ch; continue
        if ch==o: depth+=1
        elif ch==cl:
            depth-=1
            if depth==0: return i==len(s)-1
    return False
NUM=r"[0-9][0-9_]*(?:\.[0-9_]+)?(?:[eE][+-]?[0-9]+)?"
def lit_base(recv):
    s=strip_outer(recv.strip())
    if not s: return None
    f=s[0]
    if f in "\"'": return "String" if len(s)>1 and s.endswith(f) else None
    if f=="`": return "String" if len(s)>1 and s.endswith("`") else None
    if f in "[{":
        cl="]" if f=="[" else "}"
        return ("Array" if f=="[" else "Object") if s.endswith(cl) and bracket_ends(s) else None
    if f=="/":
        ls=s.rfind("/")
        return "RegExp" if ls>0 and re.fullmatch(r"[a-z]*", s[ls+1:]) else None
    if f.isdigit(): return "Number" if re.fullmatch(NUM, s) else None
    if f in "-+": return "Number" if re.fullmatch("["+f+"]"+NUM, s) else None
    if s in ("true","false"): return "Boolean"
    return None
def expr_class(recv):
    s=recv.strip()
    while s.startswith("(") and s.endswith(")"): s=s[1:-1].strip()
    if s.startswith("new "): return None
    if re.search(r"\|\||&&", s) or s.startswith("function"): return "EXPR"
    return None
c=sqlite3.connect(f'file:{sys.argv[1]}?mode=ro',uri=True); c.row_factory=sqlite3.Row
st={}
rows=c.execute("""select r.relationship_type t, r.target_external te, r.target_symbol_id tsid, r.metadata md
   from brain_relationship r where r.relationship_type='calls'""").fetchall()
for r in rows:
    md=json.loads(r["md"] or "{}"); ce=md.get("calleeExpression") or ""
    leaf=(r["te"] or "").split("\x00")[-1]
    if not ce.endswith("."+leaf): continue
    recv=ce[:-(len(leaf)+1)]
    b = "LITERAL" if lit_base(recv) is not None else expr_class(recv)
    if b is None: continue
    d=st.setdefault(b,{"total":0,"claimed":0,"BOUND":0,"withdrawn":0,"free":0})
    d["total"]+=1
    if md.get("externalReason")=="builtin-prototype-member": d["claimed"]+=1
    elif r["tsid"] is not None: d["BOUND"]+=1
    elif md.get("javascriptUnresolvedReceiver") is True: d["withdrawn"]+=1
    else: d["free"]+=1
print(json.dumps({"calls_rows":len(rows),"classes":st},indent=1))
