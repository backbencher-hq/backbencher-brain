import os,collections,json
stage=".tmp-julia-stage"
files=[]
for root in sorted(os.listdir(stage)):
    for dp,dn,fn in os.walk(os.path.join(stage,root)):
        dn[:]=[d for d in dn if d!='.git']
        for f in sorted(fn):
            if f.endswith('.jl'): files.append(os.path.join(dp,f))
def is_id(c): return c.isalnum() or c=='_' or ord(c)>127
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
def sym_lits(s):
    out=[]; i=0
    while i<len(s):
        if s[i]==':' and i+1<len(s) and (s[i+1].isalpha() or s[i+1]=='_'):
            j=i+2
            while j<len(s) and (is_id(s[j]) or s[j] in '!?'): j+=1
            out.append(s[i+1:j]); i=j
        else: i+=1
    return out
def parse_for_header(ln):
    """return list of (var, [names]) or [] ; handles `for x in (...)` and `for (a,b) in ((:x,:y),...)`"""
    t=ln.strip()
    if t.startswith('for ('):
        # find matching ) after for
        i=4; d=0
        while i<len(t):
            if t[i]=='(': d+=1
            elif t[i]==')':
                d-=1
                if d==0: break
            i+=1
        vars_=t[5:i].strip()
        rest=t[i+1:].strip()
        if not rest.startswith('in '): return []
        body=rest[3:].strip()
        varnames=[v.strip() for v in vars_.split(',')]
        lits=sym_lits(body)
        return [(varnames, lits)]
    if t.startswith('for '):
        rest=t[4:].strip()
        # var up to ' in ' or '='
        if ' in ' in rest: var,body=rest.split(' in ',1)
        elif '=' in rest: var,body=rest.split('=',1)
        else: return []
        var=var.strip()
        return [([var], sym_lits(body))]
    return []
def defs_in_body(body, var):
    """return candidate defined names using $var or $(var) or $(expr(var)) in definition position"""
    out=[]
    for ln in body:
        s=ln.strip()
        if s.startswith('@eval'):
            s=s[5:].strip()
        # strip leading @doc/@inline etc
        while s.startswith('@'):
            j=1
            while j<len(s) and (is_id(s[j]) or s[j] in '.!'): j+=1
            rest=s[j:].strip()
            if rest.startswith('"'):
                # skip string
                k=1
                while k<len(rest):
                    if rest[k]=='\\': k+=2; continue
                    if rest[k]=='"': k+=1; break
                    k+=1
                rest=rest[k:].lstrip()
            s=rest
        if not s: continue
        # patterns
        for kw in ('struct ','mutable struct ','abstract type ','primitive type ','function ','const ','global ','local ','macro '):
            if s.startswith(kw):
                rest=s[len(kw):].strip()
                # extract first identifier expression until ( { < : = or space
                tok=''
                j=0
                while j<len(rest) and (is_id(rest[j]) or rest[j] in '$(){}.'): tok+=rest[j]; j+=1
                if '$' in tok or ('$(' in tok):
                    out.append((kw.strip(), tok))
                else:
                    # maybe $var already handled by tok; if tok has var plain? no
                    pass
                break
        else:
            # direct method: `$period(x::...) = ...` or `($f)(...) =`
            if s.startswith('('):
                # find matching ')'
                d=0; j=0
                while j<len(s):
                    if s[j]=='(': d+=1
                    elif s[j]==')':
                        d-=1
                        if d==0: break
                    j+=1
                tok=s[1:j]
                if '$' in tok: out.append(('method','('+tok+')'))
            else:
                # leading token possibly with $ or generic
                tok=''; j=0
                while j<len(s) and (is_id(s[j]) or s[j] in '$(){}.'): tok+=s[j]; j+=1
                if '$' in tok:
                    # ensure it's a method def: next non-space char '(' or where or '=' 
                    rest=s[j:].lstrip()
                    if rest.startswith('(') or rest.startswith('where') or rest.startswith('=') or rest.startswith('{'):
                        out.append(('method',tok))
    return out
def var_in_token(tok, var):
    # check presence of $var or $(var) or $(...var...) in token
    if '$' not in tok: return False
    # strip $, split identifiers
    i=0
    while i<len(tok):
        if tok[i]=='$':
            j=i+1
            if j<len(tok) and tok[j]=='(':
                # inside parens: check var as identifier token
                d=0; k=j
                while k<len(tok):
                    if tok[k]=='(': d+=1
                    elif tok[k]==')':
                        d-=1
                        if d==0: break
                    k+=1
                inner=tok[j+1:k]
                ids=''.join((' ' if not is_id(c) else c) for c in inner)
                if var in ids.split(): return True
                i=k+1; continue
            else:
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
        if not (t.startswith('for ') or t.startswith('for(')): continue
        headers=parse_for_header(l)
        if not headers: continue
        # locate body until matching end: simple paren-aware? take lines until a line whose strip()=='end' at column indent <= for indent. Use indent.
        ind=len(l)-len(l.lstrip())
        j=i+1; body=[]
        while j<len(lines):
            if lines[j].strip()=='end' and (len(lines[j])-len(lines[j].lstrip()))<=ind: break
            body.append(lines[j]); j+=1
        if not any('@eval' in b or '@deprecate' in b for b in body): continue
        for varnames,lits in headers:
            for ln in body:
                for kind,tok in defs_in_body([ln], varnames):
                    for v in varnames:
                        if var_in_token(tok, v):
                            # map to literals: if var is tuple var? here only single vars
                            for lit in lits:
                                gen[lit].append((rel,i+1,kind,tok.strip()[:100],ln.strip()[:120]))
# dedupe
for k in list(gen):
    seen=set(); out=[]
    for x in gen[k]:
        if x in seen: continue
        seen.add(x); out.append(x)
    if out: gen[k]=out
    else: del gen[k]
print("gen names",len(gen))
json.dump(gen, open('validation/second-lanes/julia/_tmp-gen2.json','w'), indent=0)
for n in ['Year','Day','SHA1','GitCommit','redirect_stdout','BullGraph','Symmetric','Not','AbstractString','AG','StaticGraph','is_directed','testdigraphs']:
    print(n, gen.get(n,[])[:1])
