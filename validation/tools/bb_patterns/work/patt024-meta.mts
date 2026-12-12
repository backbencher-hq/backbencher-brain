import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const rows: any[] = db.prepare(
  "SELECT target_external ext, context, metadata FROM brain_relationship WHERE target_external IS NOT NULL AND target_external <> '' LIMIT 6").all()
for (const r of rows) console.log(JSON.stringify({ ext: String(r.ext).slice(0,60), context: String(r.context ?? "").slice(0,40), meta: String(r.metadata ?? "").slice(0,220) }))
console.log("--- metadata key census ---")
const all: any[] = db.prepare("SELECT metadata m FROM brain_relationship WHERE metadata IS NOT NULL AND metadata <> '' LIMIT 4000").all()
const keys = new Map<string,number>()
for (const r of all) { try { const o = JSON.parse(r.m) ; for (const k of Object.keys(o)) keys.set(k,(keys.get(k)??0)+1) } catch {} }
console.log([...keys.entries()].sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}=${v}`).join(" ")) 
