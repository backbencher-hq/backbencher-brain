import pickle,collections,sqlite3
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
haserr={r[0]:r[1] for r in db.execute("select relative_path, has_syntax_errors from brain_file")}
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
same=[r for r in rows if any(x[0]==r[3] for x in df.get(r[4],[]))]
print("same-file code decl total",len(same),counter:=collections.Counter(r[1] for r in same))
# clean only
clean=[r for r in same if haserr.get(r[4],0)==0]
print("clean",len(clean))
for r in clean:
    ds=[x for x in df[r[4]] if x[0]==r[3]]
    d=ds[0]
    print(f"{r[1]:9s} {r[3]:26s} @{r[4]}:{r[5]} decl@{d[1]}[{d[2]}] | {d[3][:90]} | row: {r[6][:60]}")
