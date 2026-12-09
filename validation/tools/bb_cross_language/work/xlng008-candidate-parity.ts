// validation/tools/bb_cross_language/work/xlng008-candidate-parity.ts
//
// XLNG-008 red-first proof. One stored row, one verdict — on every surface.
//
// The defect: `candidate` was derived from `binding_basis` ALONE at two sites
// (factsFromRows for the hover, factFromRow for the MCP agent projection), while
// the tier is derived by `classifyTier`, which since XLNG-001 lets a stored
// `bridge_mechanism` outrank the enrichment phase's `name-only` stamp. So one
// row rendered as
//     tier=import_based  candidate=true
// and the hover printed "calls into javascript via import-path — import_based …
// [candidate: name-only binding, not an interop edge]": a fact that name an
// import path and then denies it is one, in the same sentence.
//
// This gate asserts the invariant the two derivations violate: for a row whose
// stored mechanism evidences a bridge (mechanismTier(row) !== null), candidate is
// FALSE; for a row with no evidencing mechanism, the basis/bridge stamp decides.
//
// It reads real rows from a READ-ONLY handle and never writes. Run:
//   BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/xlng008-candidate-parity.ts
// Exit 0 = green, exit 1 = red.

import Database from "better-sqlite3"
import {
  factsFromRows,
  crossLanguageSection,
  storedCrossLanguageFactsByName,
  type CrossLanguageEdgeRow,
} from "../../../../src/lsp/cross_language_hover"

const DB_PATH = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const PID = "7baab08fedaf7aa67a927f3908243a282e890c15"

let checks = 0
let passed = 0
const failures: string[] = []
const check = (label: string, ok: boolean, detail = "") => {
  checks++
  if (ok) passed++
  else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

// ── 1 · the pure projection: one row in, one verdict out ─────────────────────
// The row shape measured on the reference store: the evidence phase marked the
// bridge `import-path`, then the enrichment phase stamped `bindingBasis:
// name-only` on the same row. The mechanism is the stronger evidence.
const importPathRow: CrossLanguageEdgeRow = {
  relationship_type: "calls",
  confidence: 0.5,
  bridge_mechanism: "import-path",
  other_language: "javascript",
  direction: "callee",
  evidence_class: "inferred",
  binding_basis: "name-only",
}
const [importFact] = factsFromRows([importPathRow], "python")
check("H1: hover tier for an import-path row is import_based", importFact?.tier === "import_based", `tier=${importFact?.tier}`)
check(
  "H2: and the SAME fact is NOT a candidate — a row that names an import path is an interop edge",
  importFact?.candidate === false,
  `candidate=${importFact?.candidate}`,
)
const hoverText = crossLanguageSection([importFact])
check(
  "H3: and the hover does NOT render a candidate note beside import_based",
  !hoverText.includes("[candidate:"),
  `rendered=${JSON.stringify(hoverText.split("\n").slice(-1)[0])}`,
)

// The mirror case, so a fix cannot simply delete the concept: a bare name match
// with no evidencing mechanism is still a candidate.
const nameOnlyRow: CrossLanguageEdgeRow = { ...importPathRow, bridge_mechanism: null, binding_basis: "name-only" }
const [nameOnlyFact] = factsFromRows([nameOnlyRow], "python")
check(
  "H4: a name-only row with NO mechanism is still a candidate (the concept survives)",
  nameOnlyFact?.candidate === true,
  `candidate=${nameOnlyFact?.candidate}`,
)

// The pre-flag spelling of the same thing.
const nameResolutionRow: CrossLanguageEdgeRow = { ...importPathRow, bridge_mechanism: "name-resolution", binding_basis: null }
const [nameResolutionFact] = factsFromRows([nameResolutionRow], "python")
check(
  "H5: a name-resolution row with no other mechanism is still a candidate",
  nameResolutionFact?.candidate === true,
  `candidate=${nameResolutionFact?.candidate}`,
)

// Every mechanism the table knows must clear the candidate flag, not just
// import-path — otherwise the fix covers the one row the ledger names.
for (const mechanism of ["include-chain", "ffi", "subprocess", "generated-code", "http-contract"]) {
  const [f] = factsFromRows([{ ...importPathRow, bridge_mechanism: mechanism }], "python")
  check(`H6: mechanism '${mechanism}' is never a candidate`, f?.candidate === false, `candidate=${f?.candidate}`)
}

// Case and whitespace must not change the verdict: the tier table normalizes, so
// a second derivation that compares the raw string would disagree with it.
const [upperFact] = factsFromRows([{ ...importPathRow, bridge_mechanism: " Import-Path " }], "python")
check(
  "H7: a case/space variant of import-path is neither a candidate nor a different tier",
  upperFact?.candidate === false && upperFact?.tier === importFact?.tier,
  `candidate=${upperFact?.candidate} tier=${upperFact?.tier}`,
)

// ── 2 · the agent projection agrees with the hover on the REAL stored row ─────
const db = new Database(DB_PATH, { readonly: true, fileMustExist: true })
const agent = storedCrossLanguageFactsByName(db as any, PID, "_test_query_router_integration")
const agentImport = agent.facts.find((f) => f.bridgeMechanism === "import-path")
check("A1: the real import-path row reaches the agent projection", agentImport !== undefined, `facts=${agent.facts.length}`)
check(
  "A2: its tier is import_based",
  agentImport?.tier === "import_based",
  `tier=${agentImport?.tier}`,
)
check(
  "A3: and the agent projection does NOT call it a candidate",
  agentImport?.candidate === false,
  `candidate=${agentImport?.candidate}`,
)
// The invariant, stated once over every real fact: no fact may carry a tier that
// a mechanism evidenced while also being labelled a candidate.
const contradictory = agent.facts.filter((f) => f.candidate)
check(
  "A4: NO real fact in the answer is both mechanism-evidenced and a candidate",
  contradictory.length === 0,
  `offending=${contradictory.map((f) => `${f.bridge}/${f.tier}`).join(",")}`,
)

// ── 3 · the two surfaces must state the SAME verdict ────────────────────────
const importRow = db
  .prepare("SELECT relationship_type, confidence, bridge_mechanism, line_number, metadata FROM brain_relationship WHERE bridge_mechanism = 'import-path' LIMIT 1")
  .get() as any
const hoverSurface = crossLanguageSection(
  factsFromRows(
    [
      {
        relationship_type: importRow.relationship_type,
        confidence: importRow.confidence,
        bridge_mechanism: importRow.bridge_mechanism,
        other_language: "javascript",
        direction: "callee",
        evidence_class: "inferred",
        binding_basis: "name-only",
      },
    ],
    "python",
  ),
)
check(
  "P1: both surfaces say the same thing about the same row",
  !hoverSurface.includes("[candidate:") && agentImport?.candidate === false,
  `hoverNote=${hoverSurface.includes("[candidate:")} agentCandidate=${agentImport?.candidate}`,
)
db.close()

console.log(`\nXLNG-008 candidate parity: ${passed}/${checks} checks passed`)
if (failures.length > 0) {
  console.log(`XLNG-008: RED — ${failures.length} failing check(s)`)
  process.exit(1)
}
console.log("XLNG-008: GREEN")
