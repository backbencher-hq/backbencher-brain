import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const ROOT = "/home/ishaq2321/bb_tests/repositories/element-plus"
for (const f of ["packages/components/input-number/src/input-number.vue","packages/components/switch/src/switch.vue"]) {
  const r: any = await parseFile(ROOT+"/"+f, ROOT)
  console.log("=== "+f)
  for (const rel of r.relationships ?? []) {
    if (rel.type !== "renders") continue
    console.log("  ", JSON.stringify({target: rel.target, line: rel.line, meta: rel.metadata}))
  }
}
