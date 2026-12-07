import sqlite3,glob,sys,json
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
q=lambda s:c.execute(s).fetchall()
print("=== TOKEN COST BY SYMBOL KIND ===")
print(f"{'kind':16}{'count':>9}{'chars':>14}{'avg chars':>11}{'est tokens':>13}{'% tokens':>10}")
rows=q("""SELECT symbol_type, count(*), sum(length(COALESCE(source_text,name))), 
          avg(length(COALESCE(source_text,name)))
          FROM brain_symbol GROUP BY 1 ORDER BY 3 DESC""")
tot=sum(r[2] or 0 for r in rows)
for k,n,ch,avg in rows:
    if not ch: continue
    print(f"{k:16}{n:>9,}{ch:>14,}{avg:>11.0f}{ch*0.255:>13,.0f}{ch/tot*100:>9.1f}%")
print(f"{'TOTAL':16}{sum(r[1] for r in rows):>9,}{tot:>14,}{'':>11}{tot*0.255:>13,.0f}")
