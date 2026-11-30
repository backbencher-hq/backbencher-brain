import { parseFile } from "../src/ast/pool-worker"
const f = process.argv[2]
const dir = f.substring(0, f.lastIndexOf("/"))
const r: any = await parseFile(f, dir)
const rels = (r.relationships ?? []).filter((x:any)=>String(x.type)==="renders")
console.log("total rels:", (r.relationships??[]).length, "renders:", rels.length)
for (const x of rels.slice(0,8)) console.log("  ", x.source, "->", x.target, "line", x.line_number)
