// probe-includetests.ts — find a scope where `includeTests` actually changes the answer.
import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
// Walk a wider page and look for rows whose testFilesExcluded > 0.
const wide = await callAnalyze(DIR, { mode: "dependencies", limit: 400 })
const rows = wide.json?.dependencies ?? []
const withTests = rows.filter((d: any) => (d.testFilesExcluded ?? 0) > 0)
console.log(`page of ${rows.length}; rows with testFilesExcluded>0: ${withTests.length}`)
console.log("total testFilesExcluded on page:", rows.reduce((n: number, d: any) => n + (d.testFilesExcluded ?? 0), 0))
for (const r of withTests.slice(0, 5)) console.log(`  ${r.file} -> excluded ${r.testFilesExcluded}, deps ${r.dependencies.length}, dependents ${r.dependents.length}`)
if (withTests[0]) {
  const f = withTests[0].file
  const off = await callAnalyze(DIR, { mode: "dependencies", filePath: f, limit: 5 })
  const on = await callAnalyze(DIR, { mode: "dependencies", filePath: f, limit: 5, includeTests: true })
  const shape = (a: any) => (a.json?.dependencies ?? []).map((d: any) => `${d.file} deps=${d.dependencies.length} dependents=${d.dependents.length} excluded=${d.testFilesExcluded ?? "-"}`).join(" | ")
  console.log(`\nscoped to ${f}`)
  console.log("  off:", shape(off), "summary.includeTests=", off.json?.summary?.includeTests)
  console.log("  on :", shape(on), "summary.includeTests=", on.json?.summary?.includeTests)
}
