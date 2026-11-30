import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
await getParser("swift")
const dir = "/home/ishaq2321/bb_tests/repositories/ghostty"
for (const rel of ["macos/Sources/Features/About/CyclingIconView.swift","macos/Sources/Features/About/AboutView.swift"]) {
  const r: any = await (parseFile as any)(dir+"/"+rel, dir)
  const rd = (r.relationships ?? []).filter((x:any)=>x.type==="renders")
  console.log(`${rel.split("/").pop()}: renders=${rd.length}`, rd.map((x:any)=>`${x.source}->${x.target}`).join(","))
  const views = (r.symbols??[]).filter((s:any)=>s.name==="body").map((s:any)=>s.ownerName)
  console.log(`   body owners: ${views.join(",")}`)
}
