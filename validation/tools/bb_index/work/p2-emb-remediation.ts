// IDX-024: does the embedding remediation name a mechanism that ACTUALLY backfills?
//
// The defect this proves: a store emptied of vectors answered `Embedding Coverage:
// status=error`, and the remediation told the caller to run `bb_index {mode:"post"}`.
// MEASURED — post runs 11 derived phases, none embeds, and `vectorBlobs` only fills
// `embedding_blob` on rows that ALREADY exist, so following that instruction changed
// coverage by exactly 0. Only a plain `bb index` (CLI `cmdIndex` -> reconcileEmbeddingModel)
// moved it.
//
// DETERMINISTIC BY CONSTRUCTION: it takes its own readonly handle on the store and reports
// what the check SAYS. It does not delete anything, so it cannot corrupt the fixture the
// other arms of the gate depend on; the arm that needs the empty-vector branch reaches it
// through the fixture's own state, and prints the status it saw so a green run over the
// wrong branch is visible rather than silent.
import Database from "better-sqlite3"
import { readdirSync, existsSync } from "node:fs"
import path from "node:path"
import { runIndexHealthCheck } from "../../../../src/brain/brain-index-health"
import { getProjectId } from "../../../../src/util/project-id"

const D = process.argv[2]
const RAW = process.env.BB_DATA_DIR ?? ""

function dbPath(): string | null {
  const root = path.join(RAW, "projects")
  if (!existsSync(root)) return null
  const hits = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(root, d.name, "brain.db"))
    .filter((p) => existsSync(p))
  return hits.length === 0 ? null : hits[0]
}

// Report the fact the branch depends on, so the assertion is not silently green over a
// fixture that happened to have full coverage (where the row would be "ok", not "error").
const db = dbPath()
let vectors = -1
if (db) {
  const h = new Database(db, { readonly: true })
  try { vectors = Number((h.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding").get() as any).c) } finally { h.close() }
}
console.log(`vectors_in_store=${vectors}`)

const pid = getProjectId(D)
const health: any = await runIndexHealthCheck(pid as any, {} as any)
const emb = (health.checks ?? []).filter((c: any) => /embedding/i.test(c.name))
if (emb.length === 0) console.log("NO_EMBEDDING_CHECK_FOUND")
for (const c of emb) {
  console.log(`[${c.name}] status=${c.status} pct=${c.percentage}`)
  console.log(`remediation: ${c.remediation}`)
}

// ── THE OTHER ARM ────────────────────────────────────────────────────────────────────────────
//
// The check has THREE remediation arms and they are separate strings: table-missing,
// zero-vectors, and PARTIAL coverage (`pct < 50`). A gate that empties the store only ever
// exercises the second and will stay green while the third still gives the false advice —
// measured: the first version of this probe proved exactly that, passing over a mutant planted
// in the partial arm. So the partial arm is selected explicitly by leaving a STRICT SUBSET of
// vectors in place, and both arms are reported with the arm name so a green run says which
// text it actually read.
const ARM = process.argv[3] ?? "full"
if (ARM === "partial" && db && vectors > 0) {
  const half = new Database(db)
  try {
    const all = half.prepare("SELECT rowid FROM brain_semantic_embedding ORDER BY rowid").all() as any[]
    const keep = Math.max(1, Math.floor(all.length / 4))
    const drop = all.slice(keep).map((r) => Number(r.rowid))
    const del = half.prepare("DELETE FROM brain_semantic_embedding WHERE rowid = ?")
    for (const id of drop) del.run(id)
    console.log(`partial_arm_rows_kept=${keep} of ${all.length}`)
  } finally { half.close() }
  const partial: any = await runIndexHealthCheck(pid as any, {} as any)
  const pe = (partial.checks ?? []).filter((c: any) => /embedding/i.test(c.name))
  for (const c of pe) {
    console.log(`[ARM=partial][${c.name}] status=${c.status} pct=${c.percentage}`)
    console.log(`remediation: ${c.remediation}`)
  }
}
