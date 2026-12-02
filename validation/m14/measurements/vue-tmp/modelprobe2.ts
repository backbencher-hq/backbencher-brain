import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const ROOT="/home/ishaq2321/bb_tests/repositories"
const p = ROOT+"/vue-core/packages-private/sfc-playground/src/VersionSelect.vue"
const r:any = await parseFile(p, ROOT)
const byType:Record<string,any[]>={}
for (const rel of r.relationships??[]) (byType[rel.type] ??= []).push(rel)
for (const [t,a] of Object.entries(byType)) {
  console.log(`${t} (${a.length}): ${a.map((x:any)=>x.target).slice(0,12).join(", ")}`)
}
console.log("\nreferences metadata:")
for (const rel of byType.references??[]) console.log("  ", rel.target, JSON.stringify(rel.metadata))
