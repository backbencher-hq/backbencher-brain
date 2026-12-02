import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const base = "/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/fx"
const r: any = await parseFile(base+"/d.vue", base)
console.log("SYMBOLS:")
for (const s of r.symbols) console.log(`  ${String(s.kind).padEnd(9)} ${String(s.name).padEnd(14)} owner=${s.ownerName??"-"} meta=${JSON.stringify(s.metadata??{})}`.slice(0,190))
const byType: Record<string,string[]> = {}
for (const rel of r.relationships) (byType[rel.type] ??= []).push(rel.target)
console.log("RELS:")
for (const [t,a] of Object.entries(byType)) console.log(`  ${t.padEnd(11)} ${a.length}: ${a.slice(0,12).join(", ")}`)
