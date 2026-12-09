// GRPH-007 crossCopy on a HEAVY-REUSE language: does copiesMeasuredCapped fire
// past the 500 bound, and does nameMatches report the true count?
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bettercap"
async function main() {
  const pid = getProjectId(DIR)
  // Find the most-reused names in Go.
  for (const sym of ["Error", "String", "Stringer", "func1", "parse", "New"]) {
    try {
      const r: any = await graphTraversal(pid, sym, { direction: "callers", maxDepth: 1, relationshipTypes: ["calls"] })
      console.log(`${sym.padEnd(9)} nameMatches=${String(r.summary?.crossCopy?.nameMatches).padStart(5)} capped=${String(r.summary?.crossCopy?.copiesMeasuredCapped).padStart(5)} measured=${r.summary?.crossCopy?.copiesMeasured} across=${r.summary?.crossCopy?.callersAcrossCopies} picked=${r.summary?.crossCopy?.pickedCallers}`)
    } catch (e: any) { console.log(sym, "->", String(e.message).slice(0,60)) }
  }
  process.exit(0)
}
main()
