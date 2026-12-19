import os,collections,json,sys
stage=".tmp-julia-stage"
files=[]
for root in sorted(os.listdir(stage)):
    for dp,dn,fn in os.walk(os.path.join(stage,root)):
        dn[:]=[d for d in dn if d!='.git']
        for f in sorted(fn):
            if f.endswith('.jl'): files.append(os.path.join(dp,f))
def is_id(c): return c.isalnum() or c=='_' or ord(c)>127
def sym_lits(s):
    out=[]; i=0
    while i<len(s):
        if s[i]==':' and i+1<len(s) and (s[i+1].isalpha() or s[i+1]=='_'):
            j=i+2
            while j<len(s) and (is_id(s[j]) or s[j] in '!?'): j+=1
            out.append(s[i+1:j]); i=j
        else: i+=1
    return out
def split_top(s,sep=','):
    out=[]; d=0; cur=''
    for ch in s:
        if ch in '([{': d+=1
        elif ch in ')]}': d-=1
        if ch==sep and d==0:
            out.append(cur); cur=''
        else: cur+=ch
    out.append(cur)
    return out
def matching_paren(t, i):
    d=0
    for j in range(i,len(t)):
        if t[j]=='(': d+=1
        elif t[j]==')':
            d-=1
            if d==0: return j
    return len(t)-1
def matching_bracket(t,i):
    d=0
    for j in range(i,len(t)):
        if t[j] in '([{': d+=1
        elif t[j] in ')]}':
            d-=1
            if d==0: return j
    return len(t)-1
def parse_for_header(lines,i):
    """return ([(varnames, slotlists)], hovered_end_index) where for each variable var, slotlists = list of literal values at its position across tuples"""
    t=lines[i].strip()
    # find 'for ' then split header expr `vars in rhs`
    kw='for'
    pos=t.find('for')
    if pos<0: return None
    rest=t[pos+3:].strip()
    # find ' in ' at depth 0
    d=0; inpos=-1
    for k in range(len(rest)):
        c=rest[k]
        if c in '([{': d+=1
        elif c in ')]}': d-=1
        elif d==0 and (rest.startswith(' in ',k) or (k+3==len(rest) and rest.startswith(' in',k))): inpos=k; break
    if inpos<0: return None
    lhs=rest[:inpos].strip()
    rhs=rest[inpos+4:].strip()
    # multi-line rhs: if bracket unbalanced, extend using subsequent lines
    def balance(s):
        d=0
        for ch in s:
            if ch in '([{': d+=1
            elif ch in ')]}': d-=1
        return d
    j=i
    while (rhs=='' or balance(rhs)>0) and j+1<len(lines):
        j+=1
        rhs=rhs+' '+lines[j].strip()
    # strip type annotation on array: `Tuple{...}[` -> rhs starts with `Tuple{...}[` ; find first '[' or '('
    # varnames
    if lhs.startswith('(') and lhs.endswith(')'):
        varnames=[v.strip() for v in split_top(lhs[1:-1],',') if v.strip()]
    else:
        varnames=[lhs]
    # find tuple list
    # locate first '(' or '[' in rhs
    k=0
    while k<len(rhs) and rhs[k] not in '([': k+=1
    tuples=[]
    if k<len(rhs):
        opench=rhs[k]; closech=')' if opench=='(' else ']'
        body=rhs[k+1:matching_bracket(rhs,k)]
        # if body contains top-level tuples starting with '(' => list of tuples
        parts=split_top(body,',')
        # check if parts contain '(' at start => tuple list; else plain list
        if parts and parts[0].strip().startswith('('):
            # need to re-split by top-level tuples (commas inside parens already grouped)
            tuples=[split_top(p.strip()[1:-1],',') if p.strip().startswith('(') else [p.strip()] for p in parts]
        else:
            tuples=[[p.strip()] for p in parts]
    # build slot lists
    res=[]
    for vi,v in enumerate(varnames):
        vals=[]
        for tup in tuples:
            cell=tup[vi] if vi<len(tup) else ''
            vals.extend(sym_lits(cell))
        res.append((v,vals))
    return res, j
def strip_macro_prefix(s):
    while s.startswith('@'):
        j=1
        while j<len(s) and (is_id(s[j]) or s[j] in '.!'): j+=1
        rest=s[j:].strip()
        if rest.startswith('"'):
            k=1
            while k<len(rest):
                if rest[k]=='\\': k+=2; continue
                if rest[k]=='"': k+=1; break
                k+=1
            rest=rest[k:].lstrip()
        s=rest
    return s
def top_eq(s):
    d=0
    for k in range(len(s)):
        c=s[k]
        if c in '([{': d+=1
        elif c in ')]}': d-=1
        elif c=='=' and d==0:
            if k+1<len(s) and s[k+1] in '=>': continue
            if k>0 and s[k-1] in '<>!=+*/%^&|~:': continue
            return k
    return -1
def read_name_tok(s):
    """read a definition head token: balanced parens, dotted ids, $, (), {}; stops at :: or space or comma"""
    j=0; out=''; d=0
    while j<len(s):
        c=s[j]
        if c in '([{':
            d+=1; out+=c; j+=1; continue
        if c in ')]}':
            if d==0: break
            d-=1; out+=c; j+=1; continue
        if d>0:
            out+=c; j+=1; continue
        if s.startswith('::',j): break
        if is_id(c) or c in '$.': out+=c; j+=1; continue
        break
    if out.strip() in ('.','$'): return ''
    return out
def def_tokens(bodyline):
    s=bodyline.strip()
    if s.startswith('@eval'): s=strip_macro_prefix(s[5:].strip())
    else: s=strip_macro_prefix(s)
    if not s or s.startswith('"""'): return []
    for kw in ('mutable struct ','abstract type ','primitive type ','struct ','function ','const ','global ','local ','macro '):
        if s.startswith(kw):
            rest=s[len(kw):].strip()
            if rest.startswith('('):
                e=matching_paren(rest,0); tok=rest[:e+1]
            else:
                tok=read_name_tok(rest)
            return [(kw.strip(),tok,'kw')]
    e=top_eq(s)
    lhs=s[:e].strip() if e>=0 else s.strip()
    if lhs.startswith('(') and lhs.endswith(')'):
        # (name)(args) form: take the inner name only if whole lhs is paren-name
        inner=lhs[1:-1]
        if '(' not in inner:
            return [('method',inner,'method')]
    if '(' in lhs or '{' in lhs or 'where' in lhs or '::' in lhs:
        # definition head is the name before '('
        p=lhs.find('(')
        head=lhs[:p] if p>=0 else lhs
        if head.startswith('(') and head.endswith(')'): head=head[1:-1]
        if head and '(' not in head:
            return [('method',head,'method')]
        return []
    tok=read_name_tok(lhs)
    if tok:
        return [('method',tok,'method')]
    return []
def var_in(tok, var):
    if '$' not in tok: return False
    i=0
    while i<len(tok):
        if tok[i]=='$':
            j=i+1
            if j<len(tok) and tok[j]=='(':
                e=matching_paren(tok,j)
                inner=tok[j+1:e]
                ids=''.join((' ' if not is_id(c) else c) for c in inner)
                if var in ids.split(): return True
                i=e+1; continue
            k=j
            while k<len(tok) and is_id(tok[k]): k+=1
            if tok[j:k]==var: return True
            i=k; continue
        i+=1
    return False
gen=collections.defaultdict(list)
for p in files:
    rel=p[len(stage)+1:]
    lines=open(p,encoding='utf-8',errors='ignore').read().split('\n')
    for i,l in enumerate(lines):
        t=l.strip()
        if t.startswith('@deprecate '):
            rest=t[len('@deprecate '):].strip()
            if rest.startswith('_binding'):
                rest=rest[len('_binding'):].strip()
            j=0
            while j<len(rest) and (is_id(rest[j]) or rest[j]=='!'): j+=1
            if j: gen[rest[:j]].append((rel,i+1,'deprecate','',t[:120]))
        if not (t.startswith('for ') or t.startswith('for(')): continue
        parsed=parse_for_header(lines,i)
        if not parsed: continue
        headers,hend=parsed
        if not any(vals for _,vals in headers): continue
        ind=len(l)-len(l.lstrip())
        j=hend+1; body=[]
        while j<len(lines):
            if lines[j].strip()=='end' and (len(lines[j])-len(lines[j].lstrip()))<=ind: break
            body.append(lines[j]); j+=1
        if not any('@eval' in b for b in body): continue
        for v,vals in headers:
            if not vals: continue
            for ln in body:
                for kind,tok,_ in def_tokens(ln):
                    if var_in(tok,v):
                        for val in vals:
                            gen[val].append((rel,i+1,kind,tok.strip()[:100],ln.strip()[:120]))
for k in list(gen):
    seen=set(); out=[]
    for x in gen[k]:
        key=(x[0],x[1],x[2],x[4])
        if key in seen: continue
        seen.add(key); out.append(x)
    gen[k]=out
print("gen names",len(gen))
json.dump(gen, open('validation/second-lanes/julia/_tmp-gen3.json','w'), indent=0)
for n in ['Year','Day','SHA1','GitCommit','BullGraph','Symmetric','Not','AbstractString','is_directed','StaticGraph','testdigraphs','redirect_stdout']:
    print(n, gen.get(n,[])[:2])
