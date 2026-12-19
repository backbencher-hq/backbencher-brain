import os,collections,json,pickle,sqlite3
stage=".tmp-julia-stage"
def strip_comment(line):
    out=[]; i=0; q=None; esc=False
    while i<len(line):
        c=line[i]
        if q:
            out.append(c)
            if esc: esc=False
            elif c=='\\': esc=True
            elif c==q: q=None
        else:
            if c in '"\'`': q=c; out.append(c)
            elif c=='#': break
            else: out.append(c)
        i+=1
    return ''.join(out)
def is_ident_start(c): return c.isalpha() or c=='_' or ord(c)>=0x80
def is_ident_ch(c): return c.isalnum() or c=='_' or c=='!' or ord(c)>=0x80
def read_dotted(s):
    j=0; out=''
    while True:
        if j>=len(s) or not is_ident_start(s[j]): break
        k=j+1
        while k<len(s) and is_ident_ch(s[k]): k+=1
        out=s[j:k]; j=k
        if j<len(s) and s[j]=='.':
            j+=1; continue
        break
    return out
DECL_KW=['abstract type','primitive type','mutable struct','struct','function','macro','const','module','baremodule','global','local']
def balanced(s,i,o,c):
    d=0
    while i<len(s):
        if s[i]==o: d+=1
        elif s[i]==c:
            d-=1
            if d==0: return i+1
        i+=1
    return len(s)
def decls_in_line(raw):
    s=strip_comment(raw).strip()
    if not s: return []
    while s.startswith('@'):
        j=1
        while j<len(s) and (s[j].isalnum() or s[j] in '_.!'): j+=1
        s=s[j:].strip()
    res=[]
    for kw in DECL_KW:
        if s.startswith(kw) and len(s)>len(kw) and s[len(kw)] in ' \t':
            rest=s[len(kw):].strip()
            if kw in ('const','global','local'):
                names=[]; depth=0; cur=''
                for ch in rest:
                    if ch in '([{': depth+=1
                    elif ch in ')]}': depth-=1
                    if ch==',' and depth==0:
                        names.append(cur); cur=''
                    else: cur+=ch
                names.append(cur)
                for n in names:
                    n=n.strip()
                    if n.startswith('('): n=n[1:].strip()
                    nm=read_dotted(n)
                    if nm: res.append((nm.split('.')[-1], 'kw:'+kw, s))
                return res
            nm=read_dotted(rest)
            if nm: res.append((nm.split('.')[-1],'kw:'+kw,s))
            return res
    nm=read_dotted(s)
    if not nm: return []
    j=0
    while j<len(s) and (is_ident_ch(s[j]) or s[j]=='.'): j+=1
    if s[:j]!=nm: return []
    k=j
    hasdot='.' in nm
    if k<len(s) and s[k]=='{':
        k=balanced(s,k,'{','}')
    k2=k
    while k2<len(s) and s[k2] in ' \t': k2+=1
    if not hasdot and k2<len(s) and s[k2]=='(':
        p=balanced(s,k2,'(',')')
        q=p
        while q<len(s) and s[q] in ' \t': q+=1
        if s.startswith('where',q):
            q+=5
            while q<len(s) and s[q] in ' \t': q+=1
            if q<len(s) and s[q]=='{': q=balanced(s,q,'{','}')
            else:
                while q<len(s) and (is_ident_ch(s[q]) or s[q] in '.<>'): q+=1
            while q<len(s) and s[q] in ' \t': q+=1
        if s.startswith('::',q):
            q+=2
            while q<len(s) and s[q]!='=': q+=1
            while q<len(s) and s[q] in ' \t': q+=1
        if q<len(s) and s[q]=='=' and (q+1>=len(s) or s[q+1] not in '=>') and (q==0 or s[q-1] not in '<>!=+*/%^&|~:'):
            pre=s[:q]
            if '&&' not in pre and '||' not in pre and '?' not in pre:
                res.append((nm,'short',s))
        return res
    if hasdot and k2<len(s) and s[k2]=='(':
        return res
    if hasdot: return res
    q=k
    if s.startswith('::',q):
        q+=2
        while q<len(s) and s[q]!='=': q+=1
    while q<len(s) and s[q] in ' \t': q+=1
    if q<len(s) and s[q]=='=' and (q+1>=len(s) or s[q+1] not in '=>') and (q==0 or s[q-1] not in '<>!=+*/%^&|~:'):
        pre=s[:q]
        if '&&' in pre or '||' in pre or '?' in pre: return res
        if s.rstrip().endswith(','): return res
        d=0
        for ch in s:
            if ch in '([{': d+=1
            elif ch in ')]}':
                d-=1
                if d<0: return res
        if d!=0: return res
        res.append((nm,'assign',s))
    return res

decl_by_name=collections.defaultdict(list)
decl_by_file=collections.defaultdict(list)
file_lines={}
for root in sorted(os.listdir(stage)):
    for dp,dn,fn in os.walk(os.path.join(stage,root)):
        dn[:]=[d for d in dn if d!='.git']
        for f in sorted(fn):
            if not f.endswith('.jl'): continue
            p=os.path.join(dp,f); rel=p[len(stage)+1:]
            try: lines=open(p,encoding='utf-8',errors='ignore').read().split('\n')
            except: continue
            file_lines[rel]=lines
            for i,l in enumerate(lines):
                for name,form,text in decls_in_line(l):
                    decl_by_name[name].append((rel,i+1,form,text[:160]))
                    decl_by_file[rel].append((name,i+1,form,text[:160]))
pickle.dump((dict(decl_by_name),{k:list(v) for k,v in decl_by_file.items()},file_lines), open('validation/second-lanes/julia/_tmp-scan2.pkl','wb'))
print("decl names",len(decl_by_name),"decl rows",sum(len(v) for v in decl_by_name.values()))
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
same=[r for r in rows if any(x[0]==r[3] for x in decl_by_file.get(r[4],[]))]
print("rows with same-file decl:",len(same), collections.Counter(r[1] for r in same))
byshape=collections.Counter()
for r in same:
    ds=[x for x in decl_by_file[r[4]] if x[0]==r[3]]
    byshape[ds[0][2]]+=1
print("decl forms:",byshape)
# examples per form
ex=collections.defaultdict(list)
for r in same:
    ds=[x for x in decl_by_file[r[4]] if x[0]==r[3]]
    if len(ex[ds[0][2]])<10: ex[ds[0][2]].append((r[1],r[3],r[4],r[5],ds[0][1],ds[0][3][:70]))
for k,v in ex.items():
    print("==",k)
    for x in v: print("  ",x)
