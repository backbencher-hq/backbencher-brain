import { run } from "./probe"
import * as fs from "fs"
const src = fs.readFileSync("/home/ishaq2321/bb_tests/repositories/element-plus/packages/hooks/use-namespace/index.ts", "utf8")
const { res } = await run(src, "index.ts")
console.log("symbols:", (res.symbols as any[]).map(s=>`${s.kind}:${s.name}`).join(", "))
console.log("contains:", (res.relationships as any[]).filter(r=>r.type==="contains").map(r=>`${r.source}->${r.target}`).join(", ") || "-")
console.log("calls inside:", (res.relationships as any[]).filter(r=>r.type==="calls").map(r=>`${r.source}->${r.target}${r.metadata?.typescriptUnresolvedReceiver?"(UR)":""}`).join(", ").slice(0,400))
