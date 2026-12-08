"""THE LITERAL-RECEIVER CLASSIFIER — the analyzer's OWN predicate, reproduced exactly.
This mirrors jsLiteralReceiverBase: the literal must be the WHOLE receiver (balanced brackets,
quote-aware, fullmatch on numerics). An earlier version of this script used a PREFIX match and
reported 8 false "wrong bindings" on webpack; the bug was the script's, not the analyzer's.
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
        s = s[1:-1].strip()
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
c=sqlite3.connect(f'file:{sys.argv[1]}?mode=ro',uri=True); c.row_factory=sqlite3.Row
t=cl=bd=wd=fr=0; detail=[]
for r in c.execute("""select r.target_external te, r.target_symbol_id tsid, r.metadata md, r.line_number ln, f.relative_path fp
   from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id join brain_file f on f.id=s.file_id
   where r.relationship_type='calls' and f.language='javascript'"""):
    md=json.loads(r["md"] or "{}"); ce=md.get("calleeExpression") or ""
    leaf=(r["te"] or "").split("\x00")[-1]
    if not ce.endswith("."+leaf): continue
    if lit_base(ce[:-(len(leaf)+1)]) is None: continue
    t+=1
    if md.get("externalReason")=="builtin-prototype-member": cl+=1
    elif r["tsid"] is not None:
        bd+=1
        if len(detail)<10:
            x=c.execute("select s.name,s.symbol_type,f.relative_path from brain_symbol s join brain_file f on f.id=s.file_id where s.id=?",(r["tsid"],)).fetchone()
            detail.append(f"{r['fp']}:{r['ln']} {ce[:45]!r} -> {dict(x) if x else None}")
    elif md.get("javascriptUnresolvedReceiver") is True: wd+=1
    else: fr+=1
print(json.dumps({"literalReceiverCalls":t,"claimed":cl,"WRONGLY_BOUND":bd,"withdrawn":wd,"no_disposition":fr,"bound_samples":detail},indent=1))
