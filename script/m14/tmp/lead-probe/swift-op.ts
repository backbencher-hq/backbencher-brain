import { parseFile } from "../src/ast/pool-worker"
const f = process.argv[2], dir = f.substring(0, f.lastIndexOf("/"))
const r: any = await parseFile(f, dir)
const ops = (r.symbols ?? []).filter((s:any)=>String(s.name||"").startsWith("operator "))
console.log("operator symbols:", ops.length)
for (const s of ops.slice(0,4)) console.log("  ", s.kind, JSON.stringify(s.name), "owner=", s.ownerName)
