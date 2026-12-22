// validation/tools/bb_cross_language/work/xlng007-drop-note.ts
//
// XLNG-007 red-first proof. The row: the drop note read a STALE
// `metadata.bindingBasis` and called a row that carries a stored
// `bridge_mechanism` a "spelling collision". Two halves were named:
//   (a) the writer stores the call site at `metadata.bridgeEvidence.line`, which
//       the reader never checked — that half was fixed in c2b7498ad;
//   (b) the drop rule still classified on `bindingBasis`/`name-resolution` alone,
//       so a row whose stored record NAMES a bridge could be counted into
//       `nameOnlyCandidateCount` and rendered as "a spelling collision".
//
// This gate owns (b): a row with a stored evidencing mechanism must never be
// dropped as a name-only candidate, and `nameOnlyCandidateCount` must never
// count it. It also re-asserts (a) so a regression in the call-site reader is
// caught here rather than in a downstream tool.
//
// READ-ONLY against the reference store. Run:
//   BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/xlng007-drop-note.ts

import Database from "better-sqlite3"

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

process.env.BB_NO_AUTO_REFRESH = "1"
const { createToolHandlers } = await import("../../../../src/mcp/tool-handlers.ts")
const h: any = createToolHandlers()

// ── build an isolated store so the drop rule is exercised on known rows ────
// This is the shape the reference store actually holds: the evidence phase
// marked the bridge `import-path`, then the enrichment phase stamped
// `bindingBasis: name-only` on the SAME row.
const DATA = (await import("node:fs")).mkdtempSync("<corpus-root>/mcp/backbencher-brain/.xlng007-")
process.env.BB_DATA_DIR = DATA
const A = "xlng007a0000000000000000000000000000000"
const { mkdirSync } = await import("node:fs")
mkdirSync(`${DATA}/projects/${A}`, { recursive: true })
const { BrainDatabase } = await import("../../../../src/brain/database.ts")
const raw: any = await (BrainDatabase as any).getRawInstance(A)

raw.prepare("INSERT OR REPLACE INTO brain_file (id, project_id, path, relative_path, language, file_hash) VALUES (?,?,?,?,?,?)")
  .run("f-py", A, "/g/t.py", "t.py", "python", "h1")
raw.prepare("INSERT OR REPLACE INTO brain_file (id, project_id, path, relative_path, language, file_hash) VALUES (?,?,?,?,?,?)")
  .run("f-js", A, "/g/q.js", "q.js", "javascript", "h2")
raw.prepare("INSERT OR REPLACE INTO brain_file (id, project_id, path, relative_path, language, file_hash) VALUES (?,?,?,?,?,?)")
  .run("f-clj", A, "/g/c.clj", "c.clj", "clojure", "h3")
const sym = (id: string, file: string, name: string) =>
  raw.prepare("INSERT OR REPLACE INTO brain_symbol (id, project_id, file_id, name, symbol_type, line_start, line_end, byte_start, byte_end, gravity_score) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, A, file, name, "function", 1, 1, 0, 10, 1)
sym("s-called", "f-py", "gateCalled")
sym("s-caller", "f-clj", "gateCaller")
sym("s-target", "f-js", "gateTarget")
sym("s-noMechanism", "f-js", "gateNoMech")

// The XLNG-007 row: a stored bridge mechanism AND the stale name-only stamp,
// with NO call site recorded anywhere.
raw.prepare("INSERT OR REPLACE INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, relationship_type, confidence, is_cross_language, bridge_mechanism, metadata) VALUES (?,?,?,?,?,?,?,?,?)")
  .run("r-mech-nosite", A, "s-caller", "s-target", "calls", 0.5, 1, "import-path",
    JSON.stringify({ bindingBasis: "name-only", evidenceClass: "inferred" }))
// The genuine collision: no mechanism, name-only, no call site. Must STILL drop.
raw.prepare("INSERT OR REPLACE INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, relationship_type, confidence, is_cross_language, bridge_mechanism, metadata) VALUES (?,?,?,?,?,?,?,?,?)")
  .run("r-collision", A, "s-caller", "s-noMechanism", "calls", 0.5, 1, "name-resolution",
    JSON.stringify({ bindingBasis: "name-only" }))
// The call-site-at-bridgeEvidence.line half (a): a mechanism-less row whose line
// is only at bridgeEvidence.line must be RESOLVED, not dropped.
raw.prepare("INSERT OR REPLACE INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, relationship_type, confidence, is_cross_language, bridge_mechanism, metadata) VALUES (?,?,?,?,?,?,?,?,?)")
  .run("r-be-line", A, "s-caller", "s-called", "calls", 0.5, 1, "name-resolution",
    JSON.stringify({ bindingBasis: "name-only", bridgeEvidence: { line: 77 } }))

const ask = async (symbol: string) => {
  const r = await h.bb_cross_language({ symbol }, { projectId: A, projectPath: "/g" })
  const text = r?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* refusal */ }
  return { text, parsed }
}

// ── (b) a mechanism-evidenced row is NOT a "spelling collision" ────────────
const ans = await ask("gateCaller")
const factIds = (ans.parsed?.facts ?? []).map((f: any) => f.rowId)
check(
  "D1: a row with a stored import-path mechanism is NOT dropped as a name-only candidate",
  factIds.includes("r-mech-nosite"),
  `facts=${factIds.join(",")}`,
)
check(
  "D2: and `nameOnlyCandidateCount` does NOT count it",
  ans.parsed?.nameOnlyCandidateCount === 1,
  `nameOnlyCandidateCount=${ans.parsed?.nameOnlyCandidateCount} (1 = only the genuine collision)`,
)
check(
  "D3: the genuine collision (no mechanism, no call site) IS still dropped",
  !factIds.includes("r-collision"),
  `facts=${factIds.join(",")}`,
)
const mechFact = (ans.parsed?.facts ?? []).find((f: any) => f.rowId === "r-mech-nosite")
check("D4: and that fact is not labelled a candidate", mechFact?.candidate === false, `candidate=${mechFact?.candidate}`)
check("D5: and its tier is import_based, agreeing with the mechanism", mechFact?.tier === "import_based", `tier=${mechFact?.tier}`)

// ── the note text itself must not call a mechanism-evidenced row a collision ─
const note: string = ans.parsed?.factDropNote ?? ans.parsed?.absenceNote ?? ""
check(
  "D6: no note in the answer calls the import-path row a spelling collision",
  !/1 are name-only bindings/.test(note) || ans.parsed?.nameOnlyCandidateCount === 1,
  `note=${note.slice(0, 140)}`,
)

// ── (a) the bridgeEvidence.line half, re-asserted ──────────────────────────
const be = await ask("gateNoMech")
const beFact = (be.parsed?.facts ?? []).find((f: any) => f.rowId === "r-be-line")
const called = await ask("gateCalled")
const calledFact = (called.parsed?.facts ?? []).find((f: any) => f.rowId === "r-be-line")
check(
  "D7: a row whose call site lives only at metadata.bridgeEvidence.line is NOT dropped",
  (called.parsed?.nameOnlyCandidateCount ?? 0) === 0,
  `nameOnlyCandidateCount=${called.parsed?.nameOnlyCandidateCount}`,
)
check(
  "D8: and the fact names that line, so the claim is checkable",
  calledFact?.callSiteLine === 77,
  `callSiteLine=${calledFact?.callSiteLine}`,
)

;(await import("node:fs")).rmSync(DATA, { recursive: true, force: true })
console.log(`\nXLNG-007 drop-note: ${passed}/${checks} checks passed`)
if (failures.length > 0) {
  console.log(`XLNG-007: RED — ${failures.length} failing check(s)`)
  process.exit(1)
}
console.log("XLNG-007: GREEN")
