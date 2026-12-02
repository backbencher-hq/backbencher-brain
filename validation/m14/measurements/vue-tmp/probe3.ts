import { readFileSync } from "node:fs"
import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const p = "/home/ishaq2321/bb_tests/repositories/element-plus/docs/.vitepress/vitepress/components/globals/vp-changelog.vue"
const r: any = await parseFile(p, "/home/ishaq2321/bb_tests/repositories/element-plus")
const imps = (r.relationships ?? []).filter((x: any) => x.type === "imports")
console.log("=== imports edges:", imps.length)
for (const i of imps) console.log(JSON.stringify({target: i.target, meta: i.metadata}))
