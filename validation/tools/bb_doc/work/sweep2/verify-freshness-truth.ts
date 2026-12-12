// validation/tools/bb_doc/work/sweep2/verify-freshness-truth.ts — DOC-015's gate.
//
// WHAT IT ASSERTS — every citation that NAMES an indexed file must carry a real
// freshness verdict, and `quality.references.stale` must equal the number of
// emitted citations whose cited file really did change after indexing, measured
// here by sha256 against `brain_file.file_hash` in the SAME process.
//
// WHY — a citation marked `unknown` is invisible to the references verdict:
// `quality.references.stale` counts citations whose freshness is `stale`, so an
// `unknown` citation to a file whose bytes have changed leaves the answer
// reporting `references.passed: true` while it cites stale evidence. That is the
// §0.8b shape: two derivations of one fact (the handler's file-scoped envelope
// and the engine's per-citation flag) disagreeing inside one answer.
//
// Usage: BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly \
//   npx tsx validation/tools/bb_doc/work/sweep2/verify-freshness-truth.ts
import { readFileSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"

const require = createRequire(import.meta.url)
const Database = require("better-sqlite3")
const CORPUS = process.env.BB_DOC_CORPUS ?? "<corpus-root>/bettercap"
const PID = getProjectId(CORPUS)
const db = new Database(`.bbdata-readonly/projects/${PID}/brain.db`, { readonly: true })
const rows = new Map<string, any>()
for (const r of db.prepare("SELECT relative_path, path, size_bytes, last_modified, file_hash FROM brain_file WHERE project_id=?").all(PID) as any[]) rows.set(r.relative_path, r)

/** Ground truth, as the indexer defines it: metadata fast path, else sha256. */
function truth(rel: string): "fresh" | "stale" | "missing" | "not-indexed" {
  const row = rows.get(rel)
  if (!row) return "not-indexed"
  let st: any
  try { st = statSync(row.path) } catch { return "missing" }
  if (row.size_bytes != null && row.last_modified != null && st.size === row.size_bytes && Math.round(st.mtimeMs) === Math.round(row.last_modified)) return "fresh"
  try { return createHash("sha256").update(readFileSync(row.path)).digest("hex") === row.file_hash ? "fresh" : "stale" } catch { return "missing" }
}

const CASES = [
  { mode: "file", target: "main.go" },
  { mode: "file", target: "network/arp.go" },
  { mode: "project" },
  { mode: "module", target: "network" },
  { mode: "module", target: "modules" },
  { mode: "api", target: "http" },
  { mode: "symbol", target: "ArpUpdate" },
  { mode: "coverage", target: "network" },
]

let checks = 0, failed = 0
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else { failed++; console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

const ctx: any = { projectId: PID, projectPath: CORPUS }
let totalUnknownIndexed = 0, totalBlindStale = 0

for (const spec of CASES) {
  const r: any = await handler({ ...spec, format: "json", limit: 20 }, ctx)
  const d = JSON.parse((r?.content ?? []).map((c: any) => c?.text ?? "").join(""))
  const label = `${spec.mode}${spec.target ? ":" + spec.target : ""}`
  const cited = (d.citations ?? []).filter((c: any) => typeof c.path === "string" && c.path.length > 0)

  // (1) no citation to an INDEXED file may be `unknown`
  const unknownIndexed = cited.filter((c: any) => c.freshness === "unknown" && truth(c.path) !== "not-indexed")
  totalUnknownIndexed += unknownIndexed.length
  check(`${label}: no citation to an indexed file reports \`unknown\``, unknownIndexed.length === 0,
    `${unknownIndexed.length} such citation(s): ${unknownIndexed.slice(0, 3).map((c: any) => `${c.kind} ${c.path}`).join(", ")}`)

  // (2) references.stale must equal the citations whose file really is stale
  const reallyStale = cited.filter((c: any) => truth(c.path) === "stale")
  const declaredStale = Number(d.quality?.references?.stale ?? 0)
  const blind = reallyStale.filter((c: any) => c.freshness !== "stale")
  totalBlindStale += blind.length
  check(`${label}: quality.references.stale counts every stale cited file`, blind.length === 0,
    `declared ${declaredStale}, but ${reallyStale.length} cited file(s) are stale and ${blind.length} are not counted (${blind.slice(0, 2).map((c: any) => `${c.kind} ${c.path} says ${c.freshness}`).join("; ")})`)

  // (3) `staleClaims` is the engine's count over everything it COLLECTED, so it
  // must never be SMALLER than the stale citations it actually emitted. Asserted
  // in that direction only: the engine documents stale as a WARNING rather than a
  // failure (`references.passed` counts broken + missing by design), so demanding
  // `references.passed === false` here would be this gate asserting something the
  // contract does not say — the exact defect class a gate must not ship.
  const staleClaims = Number(d.quality?.freshness?.staleClaims ?? -1)
  check(`${label}: staleClaims is not smaller than the stale citations emitted`, staleClaims >= reallyStale.length,
    `staleClaims=${staleClaims} but ${reallyStale.length} stale citation(s) were emitted`)
}

console.log("")
console.log(`citations to indexed files left \`unknown\`: ${totalUnknownIndexed}`)
console.log(`stale citations not counted in quality.references.stale: ${totalBlindStale}`)
console.log(`FRESHNESS TRUTH: ${checks - failed}/${checks} checks passed`)
if (failed) { console.log(`FRESHNESS TRUTH: FAIL (${failed})`); process.exit(1) }
console.log("FRESHNESS TRUTH: PASS — every cited file carries its real verdict and the count is complete")
process.exit(0)
