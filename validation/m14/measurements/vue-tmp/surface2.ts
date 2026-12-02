import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const base = "/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/fx"
for (const f of ["a.vue","b.vue"]) {
  const r: any = await parseFile(base+"/"+f, base)
  console.log(`\n===== ${f}  symbols=${r.symbols.length} rels=${r.relationships.length} fallback=${r.fallback}`)
  console.log("SYMBOLS:")
  for (const s of r.symbols) console.log(`   ${String(s.kind).padEnd(10)} ${String(s.name).padEnd(22)} owner=${s.ownerName??"-"}  meta=${Object.keys(s.metadata??{}).join(",")}`)
  const byType: Record<string,string[]> = {}
  for (const rel of r.relationships) { (byType[rel.type] ??= []).push(`${rel.target}`) }
  console.log("RELATIONSHIPS:")
  for (const [t, arr] of Object.entries(byType)) console.log(`   ${t.padEnd(12)} ${arr.length}: ${arr.slice(0,14).join(", ")}`)
}
