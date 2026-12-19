import pickle,collections,sqlite3,json
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
haserr={r[0]:r[1] for r in db.execute("select relative_path, has_syntax_errors from brain_file")}
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
same=[r for r in rows if any(x[0]==r[3] for x in df.get(r[4],[]))]
cat=collections.Counter(); ex=collections.defaultdict(list)
for r in same:
    ds=[x for x in df[r[4]] if x[0]==r[3]]
    d=ds[0]; form=d[2]; text=d[3]
    # determine qualified: find leaf occurrence in text, inspect preceding char
    idx=text.find(r[3]); qual='.'
    # better: regex-ish check for qualifier before leaf in declaration
    pre=text[:idx]
    while pre and pre[-1] in ' \t': pre=pre[:-1]
    q = pre.endswith('.')
    # also check generic function declaration leaf could be after `{` etc.
    err=haserr.get(r[4],0)
    key=(('qual' if q else 'local'), form, err)
    cat[key]+=1
    if len(ex[key])<8: ex[key].append((r[1],r[3],r[4],r[5],d[1],form,text[:80],r[6][:60]))
for k,v in sorted(cat.items(), key=lambda kv:-kv[1]): print(f"{v:4d} {k}")
print()
for k,v in ex.items():
    if k[0]=='local':
        print("==",k)
        for x in v: print("  ",x)
