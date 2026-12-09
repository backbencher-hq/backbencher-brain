// validation/tools/bb_doc/work/multilang-real.ts — DOC-008 part 2: bb_doc on the two
// REAL multi-language corpora, read from the SHARED index (read-only).
//
// Usage: BB_DATA_DIR=$HOME/.bb BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_doc/work/multilang-real.ts
import { existsSync } from "node:fs"
import { getProjectId } from "../../../../src/util/project-id"
import { generateDocumentation } from "../../../../src/intelligence/documentation/doc-engine"

let checks = 0, passed = 0
const failures: string[] = []
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) { passed++; console.log(`  ok: ${label}`) } else { failures.push(label + (detail ? ` — ${detail}` : "")); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

// One real symbol per LANGUAGE family the grader asked for. SampleApp is LIVE
// (SYS-014) so its corpus counts are printed with any figure and never compared
// across a reindex.
const REAL: Array<{ language: string; root: string; symbol: string; hint: string }> = [
  { language: "go", root: "<corpus-root>/bettercap", symbol: "NewArpSpoofer", hint: "arp_spoof.go" },
  { language: "dart", root: "<corpus-root>/SampleApp", symbol: "formatAmount", hint: "" },
  { language: "typescript", root: "<corpus-root>/SampleApp", symbol: "createSession", hint: "" },
  { language: "python", root: "<corpus-root>/SampleApp", symbol: "enhance_systemtieredindex_with_ranking", hint: "context_ranker" },
]

for (const spec of REAL) {
  if (!existsSync(spec.root)) { check(`${spec.language}: corpus present`, false, spec.root); continue }
  const projectId = getProjectId(spec.root)
  let doc: any = null
  try { doc = await generateDocumentation(projectId, spec.root, { mode: "symbol", target: spec.symbol, limit: 20, maxTokens: 8000 }) }
  catch (e: any) { check(`${spec.language}: ${spec.symbol} documents`, false, e?.message) }
  if (!doc) continue
  check(`${spec.language}: ${spec.symbol} document answers with citations`, doc.citations.length > 0, `citations=${doc.citations.length}`)
  const symCited = doc.citations.filter((c: any) => c.kind === "symbol" && String(c.symbol ?? "") === spec.symbol)
  check(`${spec.language}: ${spec.symbol} is cited as a symbol, not merely mentioned`, symCited.length > 0,
    JSON.stringify(doc.citations.map((c: any) => c.symbol).filter(Boolean).slice(0, 6)))
  check(`${spec.language}: the document declares a freshness block`, Boolean(doc.quality?.freshness?.snapshot))
  check(`${spec.language}: every fact is cited`, doc.sections.every((s: any) => s.facts.every((f: any) => f.citationIds.length > 0)))
}

console.log(`\nMULTILANG-REAL: ${passed}/${checks} checks passed`)
if (failures.length) { console.log("FAILURES:"); for (const f of failures) console.log(`  - ${f}`); console.log("MULTILANG-REAL: FAIL"); process.exit(1) }
console.log("MULTILANG-REAL: PASS")
process.exit(0)
