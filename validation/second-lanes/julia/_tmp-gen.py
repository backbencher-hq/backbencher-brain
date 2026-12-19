import os,collections,json,re,sqlite3
stage=".tmp-julia-stage"
files=[]
for root in sorted(os.listdir(stage)):
    for dp,dn,fn in os.walk(os.path.join(stage,root)):
        dn[:]=[d for d in dn if d!='.git']
        for f in sorted(fn):
            if f.endswith('.jl'): files.append(os.path.join(dp,f))
# generator extraction
gen=collections.defaultdict(list)  # name -> list of (rel,line,kind,snippet)
def sym_literals(s):
    # find :Name tokens
    out=[]; i=0
    while i<len(s):
        if s[i]==':' and i+1<len(s) and (s[i+1].isalpha() or s[i+1]=='_'):
            j=i+2
            while j<len(s) and (s[j].isalnum() or s[j]=='_'): j+=1
            out.append(s[i+1:j]); i=j
        else: i+=1
    return out
def str_literals(s):
    out=[]; i=0
    while i<len(s):
        if s[i]=='"':
            j=i+1
            while j<len(s):
                if s[j]=='\\': j+=2; continue
                if s[j]=='"': break
                j+=1
            out.append(s[i+1:j]); i=j+1
        else: i+=1
    return out
for p in files:
    rel=p[len(stage)+1:]
    lines=open(p,encoding='utf-8',errors='ignore').read().split('\n')
    for i,l in enumerate(lines):
        if '@eval' in l or '@deprecate' in l:
            # nearest previous for header within 30 lines
            hdr=None
            for k in range(i, max(-1,i-30), -1):
                t=lines[k].strip()
                if t.startswith('for ') or t.startswith('for('):
                    hdr=k; break
                if t.startswith('end') and k>i-3: break
            if hdr is not None:
                # collect header text until balanced or backslash? up to 8 lines
                htxt=' '.join(lines[hdr:hdr+8])
                # cut at ')' balancing: just gather literals in header lines that are part of for header
                # stop header at line where parens balance
                depth=0; buf=[]; started=False
                for k in range(hdr, min(len(lines),hdr+10)):
                    ln=lines[k]
                    for ch in ln:
                        if ch in '([': depth+=1; started=True
                        elif ch in ')]': depth-=1
                    buf.append(ln)
                    if started and depth<=0: break
                htxt=' '.join(buf)
                names=sym_literals(htxt)
                for n in names:
                    gen[n].append((rel,i+1,'eval-loop',htxt.strip()[:160]))
            if '@deprecate' in l:
                t=l.strip()
                if t.startswith('@deprecate'):
                    # first token after macro
                    rest=t.split('@deprecate',1)[1].strip()
                    if rest.startswith('_binding'):
                        rest=rest[len('_binding'):].strip()
                    # first name token
                    j=0
                    if j<len(rest) and (rest[j].isalpha() or rest[j]=='_'):
                        k=j+1
                        while k<len(rest) and (rest[k].isalnum() or rest[k] in '_!'): k+=1
                        gen[rest[j:k]].append((rel,i+1,'deprecate',t[:160]))
        # @eval const ($f) = ...
        if '@eval const' in l and '(' in l:
            pass
# also loops with @eval in body but with `for ... in [...]` array of tuples handled above
# also `for period in (:...)` detected
print("generated names",len(gen))
json.dump(gen, open('validation/second-lanes/julia/_tmp-gen.json','w'), indent=0)
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
hits=collections.Counter()
for r in rows:
    leaf=r[3]
    if leaf in gen: hits[leaf]+=1
print("rows hit",sum(hits.values()),"leaves",len(hits))
for k,v in hits.most_common(80): print(f"{v:4d} {k:24s} gen:{gen[k][0][0]}:{gen[k][0][1]} [{gen[k][0][2]}] {gen[k][0][3][:80]}")
