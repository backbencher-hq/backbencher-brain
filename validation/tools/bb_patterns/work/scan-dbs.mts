import { DatabaseSync } from "node:sqlite"
import { readdirSync, statSync } from "node:fs"
import path from "node:path"
const roots = process.argv.slice(2)
const out: Array<{p:string,size:number,rel:number,sym:number,files:number}> = []
for (const root of roots) {
  for (const pid of readdirSync(root)) {
    const p = path.join(root, pid, "brain.db")
    try {
      const st = statSync(p)
      const db = new DatabaseSync(p, { readOnly: true } as any)
      const rel: any = db.prepare("SELECT COUNT(*) c FROM brain_relationship").get()
      const sym: any = db.prepare("SELECT COUNT(*) c FROM brain_symbol").get()
      const fl: any = db.prepare("SELECT COUNT(*) c FROM brain_file").get()
      db.close()
      out.push({p: path.join(root,pid), size: st.size, rel: Number(rel.c), sym: Number(sym.c), files: Number(fl.c)})
    } catch {}
  }
}
out.sort((a,b)=>b.rel-a.rel)
for (const r of out.slice(0,8)) console.log(`${String(r.rel).padStart(8)} rel ${String(r.sym).padStart(7)} sym ${String(r.files).padStart(6)} files ${(r.size/1e6).toFixed(0).padStart(5)}MB  ${r.p}`)
