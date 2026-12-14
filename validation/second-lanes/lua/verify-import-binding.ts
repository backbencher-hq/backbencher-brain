// FALSIFIER for lua's `imports` FILE CLAIM (the cross-file mis-bind defect).
//
// THE DEFECT, MEASURED. `require("luassert.assert")` in `lua/luassert/spy.lua` records
// `metadata.importProjectFile = lua/luassert/assert.lua` — CORRECT, the analyzer statted the
// module file on disk — and `target_symbol_id` pointing into `lua/luassert/array.lua`, a file
// whose only relation to the import is a shared LEAF name `assert`. 59 of the 77 claimed rows on
// the store under `.tmp-s2-lua` were wrong this way, and 44 of them sit in the oracle's decided
// population. A WRONG BINDING IS WORSE THAN NO BINDING: the store holds, on the row itself, the
// evidence that refutes its own answer.
//
// WHAT THIS PROVES. Three checks, run over a COPY of the store the real pass has corrected:
//
//   (a) THE DEFECT: zero `imports` rows whose `target_symbol_id` lives in a file other than the
//       `metadata.importProjectFile` the row itself records.
//   (b) NON-VACUOUS: at least 20 claiming rows are bound INTO their claimed file — so (a) cannot
//       be satisfied by detaching everything, and cannot be satisfied by an empty population.
//   (c) CONTROL (not too wide): rows WITHOUT a claim still bind by their other rules (the
//       population is non-empty), and NONE of them was forced by this rule — no unclaimed row
//       carries `bindingBasis = import-project-file`. A fix that forced every import row to some
//       file would fail here while passing (a).
//
// The store is never opened read-write: the copy is made first, and the pass is run over it.
//
//   npx tsx validation/second-lanes/lua/verify-import-binding.ts [brain.db]
//
// exit 0 = all three checks pass; exit 1 = a check failed.
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import Database from "better-sqlite3"
import { resolveImportTargets } from "../../../src/ast/import-resolution"

const DEFAULT_DB = ".tmp-s2-lua/projects/5762de0255fa44798f0d2c0ae0fa42ac4c1e6008/brain.db"
const source = process.argv[2] ?? DEFAULT_DB
if (!fs.existsSync(source)) {
  console.error(`FATAL: no store at ${source} (pass the brain.db path as argv[2])`)
  process.exit(2)
}

// ── the copy ─────────────────────────────────────────────────────────────────────────────────
// WAL files are copied WITH the database: a copy without its WAL can be an older store than the
// one the reader just measured, and a verifier that silently reads a different store is the
// ledger's "instrument measures something else" class.
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "lua-import-binding-"))
const workDb = path.join(workDir, "brain.db")
fs.copyFileSync(source, workDb)
for (const suffix of ["-wal", "-shm"]) {
  if (fs.existsSync(source + suffix)) fs.copyFileSync(source + suffix, workDb + suffix)
}
const db = new Database(workDb)

const projectId = (
  db.prepare(`SELECT project_id FROM brain_file GROUP BY project_id ORDER BY COUNT(*) DESC LIMIT 1`).get() as
    | { project_id?: string }
    | undefined
)?.project_id
if (!projectId) {
  console.error("FATAL: the store names no project")
  process.exit(2)
}

/** One row per claiming `imports` edge, with the file its target actually lives in. */
const CLAIMED = `
  SELECT r.id AS id,
         json_extract(COALESCE(r.metadata, '{}'), '$.importProjectFile') AS claim,
         json_extract(COALESCE(r.metadata, '{}'), '$.bindingBasis') AS basis,
         r.target_symbol_id AS target,
         (SELECT sf.relative_path FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id
           WHERE ss.id = r.target_symbol_id) AS bound_file
    FROM brain_relationship r
   WHERE r.project_id = ? AND r.relationship_type = 'imports'`

const measure = () => {
  const rows = db.prepare(CLAIMED).all(projectId) as Array<{
    id: string
    claim: unknown
    basis: string | null
    target: string | null
    bound_file: string | null
  }>
  // The claim is a bare string in the lua lane and an array in the conserved lanes; both are read.
  const claimOf = (raw: unknown): string | null => {
    const first = Array.isArray(raw) ? raw[0] : raw
    return typeof first === "string" && first.trim().length > 0 ? first.trim() : null
  }
  const claimed = rows.filter((r) => claimOf(r.claim) !== null)
  const misbound = claimed.filter((r) => r.bound_file !== null && r.bound_file !== claimOf(r.claim))
  const honoured = claimed.filter((r) => r.bound_file !== null && r.bound_file === claimOf(r.claim))
  const unclaimed = rows.filter((r) => claimOf(r.claim) === null)
  const unclaimedBound = unclaimed.filter((r) => r.target !== null)
  const unclaimedForced = unclaimedBound.filter((r) => r.basis === "import-project-file")
  return { rows, claimed, misbound, honoured, unclaimedBound, unclaimedForced }
}

const before = measure()

// ── run the REAL pass over the copy ──────────────────────────────────────────────────────────
const pass = resolveImportTargets(db as never, projectId)
const after = measure()

const sample = (xs: Array<{ bound_file: string | null }>, raw: unknown): string[] =>
  xs.slice(0, 5).map((r) => `    bound=${r.bound_file ?? "-"} claimed=${String(raw)}`)

const checks: Array<{ name: string; ok: boolean; detail: string }> = []

// (a) THE DEFECT — no claimed row resolves into a file other than the one it claims.
checks.push({
  name: "a. no `imports` row binds into a file other than its importProjectFile",
  ok: after.misbound.length === 0,
  detail:
    `cross-file mis-binds: ${before.misbound.length} before the pass -> ${after.misbound.length} after` +
    (after.misbound.length > 0
      ? `\n${after.misbound
          .slice(0, 5)
          .map((r) => `    ${r.id} bound=${r.bound_file ?? "-"} claimed=${String(r.claim)}`)
          .join("\n")}`
      : ""),
})

// (b) NON-VACUOUS — the population that must land is real, and it landed.
checks.push({
  name: "b. claiming rows bind INTO their claimed file (non-vacuous: >= 20)",
  ok: after.honoured.length >= 20,
  detail: `honoured ${before.honoured.length} before -> ${after.honoured.length} after (floor 20); ` +
    `claiming rows ${after.claimed.length}, pass wrote ${pass.claimsBound} binding(s) and detached ${pass.claimsDetached}`,
})

// (c) CONTROL — unclaimed rows are not forced by this rule.
checks.push({
  name: "c. unclaimed rows bind by their own rules and are never forced by the file-claim rule",
  ok: after.unclaimedBound.length > 0 && after.unclaimedForced.length === 0,
  detail: `unclaimed bound ${before.unclaimedBound.length} before -> ${after.unclaimedBound.length} after ` +
    `(must stay non-zero); forced by import-project-file: ${after.unclaimedForced.length} (must be 0)` +
    (sample(after.unclaimedForced as never, null).length ? `\n${sample(after.unclaimedForced as never, null).join("\n")}` : ""),
})

let failed = 0
for (const c of checks) {
  console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}\n      ${c.detail.replace(/\n/g, "\n      ")}`)
  if (!c.ok) failed++
}
console.log(
  `\nstore: ${source}\n` +
  `pass: scanned ${pass.scanned} · bound ${pass.claimsBound} · already-honoured ${pass.claimsHonoured} · ` +
  `detached ${pass.claimsDetached}`,
)

db.close()
fs.rmSync(workDir, { recursive: true, force: true })
process.exit(failed === 0 ? 0 : 1)
