// validation/tools/bb_cross_language/work/xlng005-006-availability.ts
//
// XLNG-005 / XLNG-006 red-first proof. Two related honesty defects in the
// `availability` block:
//
//  XLNG-005 — `availability.projectFlaggedEdges` is read from the PHASE's own
//  record and never reconciled with the store, so one answer could say
//  `projectFlaggedEdges: 4` beside `storedRowCount: 1`. Two numbers in one
//  payload asserting different things about the same fact.
//
//  XLNG-006 — a read observes a store that can be mutating underneath it, with
//  no staleness/consistency declaration at all. The fix states the READING's own
//  consistency (a single read transaction, so the counts are a point-in-time
//  snapshot) and reports how far the phase record is from the store's own last
//  write, so a caller can see when the two describe different moments.
//
// READ-ONLY against the reference store plus its own seeded store. Run:
//   BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/xlng005-006-availability.ts

import Database from "better-sqlite3"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"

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
const ask = async (symbol: string, projectId: string) => {
  const r = await h.bb_cross_language({ symbol }, { projectId, projectPath: "/x" })
  const text = r?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* refusal */ }
  return { text, parsed }
}

// ── XLNG-005: the availability count must be reconciled with the store ─────
const real = await ask("_test_query_router_integration", PID)
const storeFlagged = Number(
  (new Database(DB_PATH, { readonly: true, fileMustExist: true })
    .prepare("SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1")
    .get(PID) as any)?.n ?? 0,
)
check("A1: the real answer carries an availability block", real.parsed?.availability !== undefined, `text=${real.text.slice(0, 90)}`)
check(
  "A2: the project-wide flagged count MATCHES what the store holds",
  real.parsed?.availability?.projectFlaggedEdges === storeFlagged,
  `reported=${real.parsed?.availability?.projectFlaggedEdges} store=${storeFlagged}`,
)
check(
  "A3: and the reconciliation is DECLARED, not left for the reader to compute",
  real.parsed?.availability?.reconciled === true || real.parsed?.availability?.reconciliation !== undefined,
  `availability=${JSON.stringify(real.parsed?.availability)}`,
)

// ── XLNG-006: the read declares its own consistency ────────────────────────
check(
  "A4: the answer declares the consistency of the read it performed",
  real.parsed?.consistency !== undefined,
  `consistency=${JSON.stringify(real.parsed?.consistency)}`,
)
check(
  "A5: and names the store moment the counts describe",
  typeof real.parsed?.consistency?.observedStoreWriteAt === "number" || real.parsed?.consistency?.observedStoreWriteAt === null,
  `observedStoreWriteAt=${real.parsed?.consistency?.observedStoreWriteAt}`,
)

// ── seeded store: a phase record that DISAGREES with the store must be named
const DATA = mkdtempSync(`${process.cwd()}/.xlng005-`)
process.env.BB_DATA_DIR = DATA
const A = "xlng005a0000000000000000000000000000000"
mkdirSync(`${DATA}/projects/${A}`, { recursive: true })
const { BrainDatabase } = await import("../../../../src/brain/database.ts")
const raw: any = await (BrainDatabase as any).getRawInstance(A)
const file = (id: string, rel: string, lang: string) =>
  raw.prepare("INSERT OR REPLACE INTO brain_file (id, project_id, path, relative_path, language, file_hash) VALUES (?,?,?,?,?,?)")
    .run(id, A, `/s/${rel}`, rel, lang, `h-${id}`)
const sym = (id: string, f: string, name: string) =>
  raw.prepare("INSERT OR REPLACE INTO brain_symbol (id, project_id, file_id, name, symbol_type, line_start, line_end, byte_start, byte_end, gravity_score) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, A, f, name, "function", 1, 1, 0, 10, 1)
file("f1", "a.py", "python")
file("f2", "b.js", "javascript")
sym("s1", "f1", "availA")
sym("s2", "f2", "availB")
// exactly ONE stored flagged row…
raw.prepare("INSERT OR REPLACE INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, relationship_type, confidence, is_cross_language, bridge_mechanism, metadata) VALUES (?,?,?,?,?,?,?,?,?)")
  .run("r1", A, "s1", "s2", "calls", 0.9, 1, "import-path", JSON.stringify({ line: 5 }))
// …while the phase record CLAIMS four. This is the XLNG-005 shape.
raw.prepare("INSERT OR REPLACE INTO brain_project_meta (project_id, key, value, time_updated) VALUES (?,?,?,?)")
  .run(A, "last_cross_language_phase", JSON.stringify({ outcome: "ok", reason: null, at: Date.now(), totalFlagged: 4 }), Date.now())

const seeded = await ask("availA", A)
check("A6: the seeded answer is real (not a refusal)", seeded.parsed !== null, `text=${seeded.text.slice(0, 90)}`)
check(
  "A7: the reported project-wide count is the STORE's 1, not the phase record's 4",
  seeded.parsed?.availability?.projectFlaggedEdges === 1,
  `reported=${seeded.parsed?.availability?.projectFlaggedEdges} store=1 phase=4`,
)
check(
  "A8: and the disagreement with the phase record is NAMED, not silently resolved",
  typeof seeded.parsed?.availability?.phaseRecordFlaggedEdges === "number",
  `phaseRecordFlaggedEdges=${seeded.parsed?.availability?.phaseRecordFlaggedEdges}`,
)
check(
  "A9: with the phase-record value reported beside it, so the caller sees both numbers",
  seeded.parsed?.availability?.phaseRecordFlaggedEdges === 4,
  `phaseRecordFlaggedEdges=${seeded.parsed?.availability?.phaseRecordFlaggedEdges}`,
)

rmSync(DATA, { recursive: true, force: true })
console.log(`\nXLNG-005/006 availability: ${passed}/${checks} checks passed`)
if (failures.length > 0) {
  console.log(`XLNG-005/006: RED — ${failures.length} failing check(s)`)
  process.exit(1)
}
console.log("XLNG-005/006: GREEN")
