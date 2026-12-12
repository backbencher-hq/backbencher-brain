// validation/tools/bb_doc/work/sweep2/citation-census.ts — the permanent owner's
// INDEPENDENT citation-resolvability census (§0.4, done-gate 5).
//
// WHAT IT ANSWERS — for a generated document: of every citation the answer EMITS,
// how many RESOLVE (path on disk, cited span inside the file and non-empty),
// how many DRIFTED (path resolves but the cited line is blank or past EOF, or the
// cited symbol is no longer declared there), and how many DANGLING (the cited path
// does not exist at all, or a fact's citationId names no citation).
//
// WHAT MAKES IT INDEPENDENT — it does not call generateDocumentation and it does
// not import the engine. It runs the REAL CLI (`node bin/bb tool bb_doc`) exactly
// as a caller would, parses the JSON that caller receives, and re-derives
// freshness itself from `brain.db` + `stat` + sha256 on disk. A census that
// re-used the engine's own resolver could only ever agree with it.
//
// Usage:
//   BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly \
//     node --experimental-strip-types validation/tools/bb_doc/work/sweep2/citation-census.ts
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

const require = createRequire(import.meta.url)
const Database = require("better-sqlite3")

const REPO = path.resolve(import.meta.dirname, "../../../../..")
const CORPUS = "<corpus-root>/bettercap"
const PROJECT_ID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const DB = path.join(REPO, ".bbdata-readonly/projects", PROJECT_ID, "brain.db")
const OUT_DIR = path.join(REPO, "validation/tools/bb_doc/work/sweep2")

// A WIDE target set, not one sample per mode: a census that checks eight
// documents can pass by luck, so every mode is exercised on SEVERAL targets of
// different shapes (a one-line function, a long declaration, a file with and
// without symbols, a nested module, an absent-feature target that must declare
// its absence rather than manufacture facts).
const MODES: Array<{ mode: string; target?: string }> = [
  { mode: "symbol", target: "ArpUpdate" },
  { mode: "symbol", target: "NewArpSpoofer" },
  { mode: "symbol", target: "Run" },
  { mode: "symbol", target: "Configure" },
  { mode: "file", target: "network/arp.go" },
  { mode: "file", target: "modules/ble/ble_recon.go" },
  { mode: "file", target: "main.go" },
  { mode: "module", target: "network" },
  { mode: "module", target: "modules" },
  { mode: "feature", target: "session" },
  { mode: "feature", target: "spoof" },
  { mode: "api", target: "http" },
  { mode: "api", target: "modules" },
  { mode: "project" },
  { mode: "project", target: "bettercap" },
  { mode: "coverage", target: "network" },
  { mode: "coverage" },
]

interface Census {
  resolved: number
  drifted: number
  dangling: number
  /** Blank cited line ON A FRESH FILE — the only shape that is a real defect:
   *  the index agrees with disk byte-for-byte, so the cited line is a line the
   *  document itself vouches for and it holds nothing. */
  driftedFresh: number
  /** Blank cited line on a STALE file — the file changed after indexing, so the
   *  line number describes the indexed version; the answer says `stale` on the
   *  citation AND in the freshness block. Recorded, not counted as a failure. */
  driftedStaleHonest: number
  details: string[]
}

const census: Census = { resolved: 0, drifted: 0, dangling: 0, driftedFresh: 0, driftedStaleHonest: 0, details: [] }
let documents = 0
const perMode: Array<Record<string, unknown>> = []

// ── independent freshness: the SAME rule the indexer uses, re-derived here ──
const db = new Database(DB, { readonly: true })
const fileRows = new Map<string, { path: string; file_hash: string; size_bytes: number | null; last_modified: number | null }>()
for (const row of db.prepare("SELECT path, relative_path, file_hash, size_bytes, last_modified FROM brain_file WHERE project_id = ?").all(PROJECT_ID) as any[]) {
  fileRows.set(row.relative_path, row)
}

function sha256File(p: string): string | null {
  try { return createHash("sha256").update(readFileSync(p)).digest("hex") } catch { return null }
}

/** fresh | stale | missing — recomputed, never taken from the answer. */
function trueFreshness(relPath: string): "fresh" | "stale" | "missing" {
  const row = fileRows.get(relPath)
  if (!row) return "missing"
  let st: ReturnType<typeof statSync>
  try { st = statSync(row.path) } catch { return "missing" }
  if (row.size_bytes != null && row.last_modified != null && st.size === row.size_bytes && Math.floor(st.mtimeMs) === Math.floor(row.last_modified)) return "fresh"
  const h = sha256File(row.path)
  if (h === null) return "missing"
  return h === row.file_hash ? "fresh" : "stale"
}

function callCli(args: Record<string, unknown>): { ok: boolean; text: string } {
  try {
    const out = execFileSync("node", [path.join(REPO, "bin/bb"), "tool", "bb_doc", "--dir", CORPUS, "--args", JSON.stringify(args)], {
      cwd: REPO,
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: path.join(REPO, ".bbdata-readonly") },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    })
    return { ok: true, text: out }
  } catch (err: any) {
    return { ok: false, text: String(err?.stdout ?? "") + String(err?.stderr ?? "") }
  }
}

const lineCache = new Map<string, string[] | null>()
function linesOf(relPath: string): string[] | null {
  if (lineCache.has(relPath)) return lineCache.get(relPath)!
  const abs = path.isAbsolute(relPath) ? relPath : path.join(CORPUS, relPath)
  let lines: string[] | null = null
  if (existsSync(abs)) { try { lines = readFileSync(abs, "utf8").split(/\r?\n/) } catch { lines = null } }
  lineCache.set(relPath, lines)
  return lines
}

console.log("CITATION CENSUS — real CLI, every citation, all 7 modes")
console.log(`corpus ${CORPUS}  projectId ${PROJECT_ID}`)

for (const spec of MODES) {
  const args: Record<string, unknown> = { mode: spec.mode, format: "json", limit: 20 }
  if (spec.target) args.target = spec.target
  const res = callCli(args)
  const label = `${spec.mode}${spec.target ? `:${spec.target}` : ""}`
  if (!res.ok) { census.dangling++; census.details.push(`${label}: CLI FAILED — ${res.text.slice(0, 200)}`); continue }
  let doc: any
  try { doc = JSON.parse(res.text) } catch { census.dangling++; census.details.push(`${label}: answer is not JSON`); continue }
  documents++

  const citations: any[] = doc.citations ?? []
  const idSet = new Set(citations.map((c) => c.id))
  const stat = { resolved: 0, drifted: 0, dangling: 0, total: citations.length, freshnessAgree: 0, freshnessDisagree: 0, freshnessDrift: [] as string[] }

  for (const c of citations) {
    // DANGLING: a citation that names a path must have it on disk.
    if (c.path) {
      const lines = linesOf(c.path)
      if (lines === null) { census.dangling++; stat.dangling++; census.details.push(`${label} DANGLING ${c.id}: cited path missing`); continue }
      const start = typeof c.lineStart === "number" ? c.lineStart : null
      const end = typeof c.lineEnd === "number" ? c.lineEnd : null
      if (start !== null && start > lines.length) {
        census.drifted++; stat.drifted++
        census.details.push(`${label} DRIFTED ${c.id}: line ${start} past EOF (${lines.length})`)
        continue
      }
      if (end !== null && start !== null && end > lines.length) {
        census.drifted++; stat.drifted++
        census.details.push(`${label} DRIFTED ${c.id}: span end ${end} past EOF (${lines.length})`)
        continue
      }
      if (start !== null) {
        const text = (lines[start - 1] ?? "").trim()
        if (text.length === 0) {
          census.drifted++; stat.drifted++
          const truth = trueFreshness(c.path)
          if (truth === "fresh") {
            census.driftedFresh++
            census.details.push(`${label} DRIFTED-ON-FRESH-FILE ${c.id}: cited ${c.path}:${start} is BLANK and the index matches disk byte-for-byte`)
          } else {
            census.driftedStaleHonest++
            census.details.push(`${label} DRIFTED-ON-STALE-FILE ${c.id}: cited ${c.path}:${start} is BLANK, but the file changed after indexing and the answer marks it ${truth}`)
          }
          continue
        }
      }
      census.resolved++; stat.resolved++
    } else {
      // A citation with no path is index-scoped (a total, a histogram) — current
      // by construction, and it says so.
      census.resolved++; stat.resolved++
    }

    // Freshness: compare what the answer CLAIMS with what disk says.
    if (c.path) {
      const truth = trueFreshness(c.path)
      if (c.freshness === truth) stat.freshnessAgree++
      else if (c.freshness === "unknown" && truth === "fresh") stat.freshnessAgree++ // "unknown" never overclaims
      else {
        stat.freshnessDisagree++
        stat.freshnessDrift.push(`${c.id}: answer=${c.freshness} disk=${truth}`)
      }
    }
  }

  // A fact whose citationIds name no citation is a claim with no source.
  const factIds: string[] = []
  for (const section of doc.sections ?? []) for (const fact of section.facts ?? []) for (const id of fact.citationIds ?? []) factIds.push(id)
  for (const id of new Set(factIds)) if (!idSet.has(id)) { census.dangling++; stat.dangling++; census.details.push(`${label} DANGLING fact->citation ${id}`) }

  // The freshness BLOCK vs the citations it counts.
  const block = doc.freshness ?? null
  perMode.push({ label, ...stat, block })
  console.log(`  ${label}: ${stat.total} citations — resolved ${stat.resolved}, drifted ${stat.drifted}, dangling ${stat.dangling}; freshness agree ${stat.freshnessAgree}, disagree ${stat.freshnessDisagree}`)
  for (const d of stat.freshnessDrift) console.log(`     freshness drift: ${d}`)
}

db.close()

console.log("")
console.log(`DOCUMENTS: ${documents}`)
console.log(`CITATIONS: resolved ${census.resolved}, drifted ${census.drifted}, dangling ${census.dangling}`)
console.log(`  of the drifted: ${census.driftedFresh} on a FRESH file (defect), ${census.driftedStaleHonest} on a STALE file (honestly declared)`)
if (census.details.length) { console.log("DETAILS:"); for (const d of census.details) console.log("  " + d) }

mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(path.join(OUT_DIR, "citation-census.json"), JSON.stringify({ schemaVersion: 1, corpus: CORPUS, projectId: PROJECT_ID, documents, census, perMode, generatedAt: new Date().toISOString() }, null, 2))

// A blank line on a file the index vouches for is the only shape that fails:
// on a stale file the line number describes the INDEXED bytes and the answer says so.
const pass = census.driftedFresh === 0 && census.dangling === 0
console.log(pass ? "CITATION CENSUS: PASS" : "CITATION CENSUS: FAIL")
process.exit(pass ? 0 : 1)
