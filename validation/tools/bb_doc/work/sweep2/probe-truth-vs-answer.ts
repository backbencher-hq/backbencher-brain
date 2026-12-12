// DOC-015: compare the answer's own freshness claims to sha256 ground truth, for
// exactly the files that answer cites, measured in the same process at one instant.
import { readFileSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import path from "node:path"
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"

const require = createRequire(import.meta.url)
const Database = require("better-sqlite3")
const CORPUS = "<corpus-root>/bettercap"
const PID = getProjectId(CORPUS)
const db = new Database(`.bbdata-readonly/projects/${PID}/brain.db`, { readonly: true })

const rows = new Map<string, any>()
for (const r of db.prepare("SELECT relative_path, path, size_bytes, last_modified, file_hash FROM brain_file WHERE project_id=?").all(PID) as any[]) rows.set(r.relative_path, r)

function truth(rel: string): string {
  const row = rows.get(rel)
  if (!row) return "not-indexed"
  let st: any
  try { st = statSync(row.path) } catch { return "missing" }
  if (row.size_bytes != null && row.last_modified != null && st.size === row.size_bytes && Math.floor(st.mtimeMs) === Math.floor(row.last_modified)) return "fresh(meta)"
  const h = createHash("sha256").update(readFileSync(row.path)).digest("hex")
  return h === row.file_hash ? "fresh(hash)" : "STALE"
}

const ctx: any = { projectId: PID, projectPath: CORPUS }
for (const spec of [{ mode: "file", target: "main.go" }, { mode: "project" }]) {
  const r: any = await handler({ ...spec, format: "json", limit: 20 }, ctx)
  const d = JSON.parse((r?.content ?? []).map((c: any) => c?.text ?? "").join(""))
  const cites = d.citations.filter((c: any) => c.path)
  console.log(`\n=== ${spec.mode}${spec.target ? ":" + spec.target : ""} — ${cites.length} file-backed citations ===`)
  console.log(`block says: ${JSON.stringify({ fresh: d.freshness.fresh, stale: d.freshness.stale, missing: d.freshness.missing })}`)
  console.log(`quality.references says: stale=${d.quality.references.stale} missing=${d.quality.references.missing} passed=${d.quality.references.passed}`)
  console.log(`quality.freshness says: passed=${d.quality.freshness.passed} staleClaims=${d.quality.freshness.staleClaims}`)
  console.log("per-citation (answer vs sha256 ground truth):")
  let liars = 0
  for (const c of cites) {
    const t = truth(c.path)
    const answerSaysFresh = c.freshness === "fresh"
    // A claim is WRONG when it says fresh but the bytes changed, or stale when they did not.
    const wrong = (answerSaysFresh && t === "STALE") || (c.freshness === "stale" && t.startsWith("fresh"))
    if (wrong) liars++
    console.log(`  ${wrong ? "WRONG " : "ok    "} ${c.kind.padEnd(12)} ${c.path.padEnd(46)} answer=${String(c.freshness).padEnd(8)} truth=${t}`)
  }
  console.log(`WRONG citations: ${liars}`)
}
process.exit(0)
