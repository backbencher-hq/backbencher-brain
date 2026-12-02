import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const p = "/home/ishaq2321/bb_tests/repositories/element-plus/docs/.vitepress/vitepress/components/globals/vp-changelog.vue"
const r: any = await parseFile(p, "/home/ishaq2321/bb_tests/repositories/element-plus")
console.log("fallback:", r.fallback, "conf:", r.confidence, "success:", r.success)
const calls = (r.relationships ?? []).filter((x: any) => x.type === "calls")
console.log("calls:", calls.length)
for (const c of calls) console.log(JSON.stringify({target: c.target, line: c.line, meta: c.metadata}))
