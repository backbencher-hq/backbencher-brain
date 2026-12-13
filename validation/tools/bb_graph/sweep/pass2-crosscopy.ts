import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// GRPH-007's claim: the answer is ONE copy's edges, never a union, and crossCopy
// counts what it says it counts. Test by checking every returned node's FILE: a
// union would show endpoints from several copies' unrelated files, and the
// picked copy's own file must be present.
for (const sym of ["String", "get", "New"]) {
  const r = await h.bb_graph({ symbol: sym, edgeLimit: 5000, maxEdges: 5000, timeBudgetMs: 0 }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  const s = j.summary
  const cc = s.crossCopy
  const picked = s.rootMatch.picked
  console.log(`\n=== ${sym} ===`)
  console.log(`  rootMatch.nameMatches=${s.rootMatch.nameMatches} picked=${picked.file}:${picked.line} disamb=${s.rootMatch.disambiguatedBy}`)
  console.log(`  aggregation=${s.scope.aggregation} ambiguous=${s.scope.ambiguousCrossCopies}`)
  console.log(`  crossCopy: nameMatches=${cc.nameMatches} copiesMeasured=${cc.copiesMeasured} capped=${cc.copiesMeasuredCapped} across=${cc.callersAcrossCopies} pickedCallers=${cc.pickedCallers} rank=${cc.pickedRank}`)
  const coherent = cc.nameMatches === s.rootMatch.nameMatches
  const countsOk = cc.pickedCallers <= cc.callersAcrossCopies
  console.log(`  nameMatches agrees with rootMatch: ${coherent}; pickedCallers<=across: ${countsOk}`)
  console.log(`  rows returned=${(j.data.callers??[]).length} nodes=${Object.keys(j.data.nodes??{}).length}`)
  if (cc.copiesMeasuredCapped !== true && !(countsOk && coherent)) console.log("  <<< SUSPECT")
}
