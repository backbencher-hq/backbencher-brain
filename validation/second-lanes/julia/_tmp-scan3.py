import pickle,collections,sqlite3
dn,df,fl=pickle.load(open('validation/second-lanes/julia/_tmp-scan2.pkl','rb'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
haserr={r[0]:r[1] for r in db.execute("select relative_path, has_syntax_errors from brain_file")}
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
same=[r for r in rows if any(x[0]==r[3] for x in df.get(r[4],[]))]
print("same total",len(same))
cat=collections.Counter()
for r in same:
    ds=[x for x in df[r[4]] if x[0]==r[3]]
    d=ds[0]
    form=d[2]; err=haserr.get(r[4],0)
    cat[(form,err)]+=1
for k,v in sorted(cat.items(), key=lambda kv:-kv[1]): print(f"{v:4d} {k}")
# For err=0 forms: list files
for form in ['assign','short','kw:function','kw:struct','kw:const','kw:global','kw:local','kw:macro','kw:abstract type','kw:primary','kw:mutable struct']:
    ss=[r for r in same if any(x[0]==r[3] for x in df[r[4]]) and haserr.get(r[4],0)==0 and [x for x in df[r[4]] if x[0]==r[3]][0][2]==form]
    if ss:
        print("== clean",form,len(ss),collections.Counter(r[4] for r in ss).most_common(12))
