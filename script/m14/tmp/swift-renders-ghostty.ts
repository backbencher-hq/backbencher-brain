import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
await getParser("swift")
const dir = "/home/ishaq2321/bb_tests/repositories/ghostty"
for (const rel of ["macos/Sources/Helpers/URLHoverBanner.swift","macos/Sources/Helpers/MetalView.swift","macos/Sources/Helpers/Backport.swift"]) {
  const r: any = await (parseFile as any)(dir + "/" + rel, dir)
  const rd = (r.relationships ?? []).filter((x: any) => x.type === "renders")
  console.log(`${rel}: symbols ${(r.symbols??[]).length} renders ${rd.length}`, rd.map((x:any)=>`${x.source}->${x.target}`).join(" "))
  const bodies = (r.symbols??[]).filter((s:any)=>s.name==="body")
  console.log(`   body symbols: ${bodies.length}`)
}
