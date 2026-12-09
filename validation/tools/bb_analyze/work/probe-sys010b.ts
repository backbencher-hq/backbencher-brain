// probe-sys010b.ts — read each door at its OWN published path and compare the FACTS.
import { callAnalyze } from "./harness"
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(DIR) as any
for (const NAME of ["dispose", "build", "title", "initState"]) {
  const a = await callAnalyze(DIR, { mode: "callers", target: NAME })
  const g = await graphTraversal(pid, NAME, { direction: "callers", maxDepth: 5, timeBudgetMs: 2000 })
  const imp = JSON.parse((await (createToolHandlers() as any)["bb_impact"]({ symbol: NAME }, { projectId: pid, projectPath: DIR })).content[0].text)
  const an = a.json?.rootResolution, gr = g.rootResolution, ir = imp?.data?.rootMatch
  console.log(`\n${NAME}:`)
  console.log(`  nameMatches   analyze=${an?.nameMatches} graph=${gr?.nameMatches} impact=${ir?.nameMatches}`)
  console.log(`  via           analyze=${an?.via} graph=${gr?.via} impact=${ir?.via}`)
  console.log(`  picked/answeredAbout` +
    ` analyze=${JSON.stringify(an?.picked?.file)}:${an?.picked?.line}` +
    ` graph=${JSON.stringify(gr?.picked?.file)}:${gr?.picked?.line}` +
    ` impact=${JSON.stringify(ir?.answeredAbout)}`)
  console.log(`  disambiguatedBy analyze=${an?.disambiguatedBy} graph=${gr?.disambiguatedBy} impact=${ir?.disambiguatedBy ?? "(absent)"}`)
  console.log(`  crossCopy.nameMatches analyze=${a.json?.summary?.crossCopy?.nameMatches} impact=${imp?.summary?.crossCopy?.nameMatches}`)
  console.log(`  totalCallers analyze=${a.json?.summary?.totalCallers} graph=${g.summary?.totalCallers}`)
}
