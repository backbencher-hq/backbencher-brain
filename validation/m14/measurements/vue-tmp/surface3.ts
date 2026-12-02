import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const base = "/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/fx"
const r: any = await parseFile(base+"/c.vue", base)
console.log(`symbols=${r.symbols.length} rels=${r.relationships.length} fallback=${r.fallback}`)
for (const s of r.symbols) console.log(`  ${String(s.kind).padEnd(9)} ${String(s.name).padEnd(20)} owner=${s.ownerName??"-"}`)
const byType: Record<string,string[]> = {}
for (const rel of r.relationships) (byType[rel.type] ??= []).push(rel.target)
console.log("RELS:")
for (const [t,a] of Object.entries(byType)) console.log(`  ${t.padEnd(11)} ${a.length}: ${a.slice(0,16).join(", ")}`)
