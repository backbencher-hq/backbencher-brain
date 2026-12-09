// GRPH-007 across languages: heavy name reuse (Dart). Does nameMatches report the
// true copy count, and does copiesMeasuredCapped fire past the bound?
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/SampleApp/lib"
async function main() {
  const pid = getProjectId(DIR)
  const raw = await BrainDatabase.getRawInstance(pid, { readonly: true })
  // The truly heavy names in this corpus.
  const top = raw.prepare(`SELECT name, COUNT(*) c FROM brain_symbol WHERE project_id=? GROUP BY name HAVING c>50 ORDER BY c DESC LIMIT 6`).all(pid) as any[]
  console.log("heaviest names: " + JSON.stringify(top))
  for (const t of top) {
    try {
      const r: any = await graphTraversal(pid, t.name, { direction: "callers", maxDepth: 1 })
      const cc = r.summary?.crossCopy ?? {}
      console.log(`${String(t.name).padEnd(16)} storedCopies=${String(t.c).padStart(5)} nameMatches=${String(cc.nameMatches).padStart(5)} capped=${cc.copiesMeasuredCapped} measured=${cc.copiesMeasured} across=${cc.callersAcrossCopies} picked=${cc.pickedCallers}`)
    } catch (e: any) { console.log(t.name, "->", String(e.message).slice(0, 70)) }
  }
  process.exit(0)
}
main()
