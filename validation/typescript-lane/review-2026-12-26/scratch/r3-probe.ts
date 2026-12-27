import * as fs from "fs"
import { run } from "./probe"
const R = process.env.HOME + "/bb_tests/repositories/element-plus/"
for (const f of ["packages/utils/raf.ts", "packages/utils/vue/validator.ts"]) {
  const src = fs.readFileSync(R + f, "utf8")
  const { res } = await run(src, f)
  console.log("==", f)
  console.log(" SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log(" RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}`).join(" | "))
}
