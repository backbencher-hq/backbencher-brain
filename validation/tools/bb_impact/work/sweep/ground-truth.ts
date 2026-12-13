// Independent ground truth for bb_impact's reverse-dependency set.
//
// WHAT THIS IS — a from-scratch re-implementation of the dependency walk, run
// directly against the index's brain_relationship rows with plain SQL. It shares
// NO code with src/lsp/impact.ts or the graph engine, so agreement between the two
// is evidence and disagreement is a measurement of the tool, not of itself.
//
// The rule it models, taken from the tool's own published `rule` block:
//   relationship types  calls, instantiates, extends, implements
//   depth               5 (the walk records dependents at depths 0..4)
//   owner cascade       a symbol S is a dependent when a row targets S OR any
//                       symbol whose owner_symbol_id falls in S's cascade range
//                       [prefix, prefix + ";") where prefix = id up to last ":"
//   noise policy        hard-noise symbol names and hard-noise paths dropped
//
// Usage: node --experimental-strip-types ... via tsx. Read-only on the index.
import Database from "better-sqlite3"

// Explicit override only: reading argv here made an importing module's symbol
// argument become the database path, which failed as SQLITE_CANTOPEN.
const DB = process.env.BB_SWEEP_DB ?? ".bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db"
const PROJECT = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const REL_TYPES = ["calls", "instantiates", "extends", "implements"]
const MAX_DEPTH = 5
const BATCH = 200
const EXPANSION_CEILING = 2000
const SCAN_CEILING = 50000

// ── the noise policy, mirrored from src/ast/analysis-exclusions.ts ────────────
const NOISE_DIR_SEGMENTS = new Set([
  "baselines", "snapshots", "__snapshots__", "__generated__", "generated", "gen",
  "fixtures", "node_modules", "vendor", "dist", "build", "coverage", "__pycache__",
])
const NOISE_SUFFIX = [".d.", ".min.", "-min.", ".bundle.", ".chunk.", ".generated.", ".gen.", ".map", ".g.cs", ".g.ts", ".g.js", ".g.fs"]

function isHardNoisePath(rel: string): boolean {
  const lower = (rel ?? "").toLowerCase()
  const base = lower.split("/").pop() ?? ""
  if (NOISE_SUFFIX.some((s) => lower.endsWith(s) || base.includes(s.slice(1, -1) + ".") === false && false)) {
    // exact suffix test only; the base.includes branch above is inert by design
    for (const s of NOISE_SUFFIX) if (lower.endsWith(s)) return true
  }
  for (const s of NOISE_SUFFIX) if (lower.endsWith(s)) return true
  return lower.split("/").some((seg) => NOISE_DIR_SEGMENTS.has(seg))
}

// Generated / placeholder names. Kept in sync with isNoiseSymbolName's shape
// rules; the plain length and prefix rules cover every case on this corpus.
function isNoiseSymbolName(name: string): boolean {
  if (!name) return true
  if (name.length > 500) return true
  if (/^(anonymous|anon|unnamed)[_-]/i.test(name)) return true
  if (/^(block|lambda)[_-]\d+/i.test(name)) return true
  if (/^object_\d+$/.test(name)) return true
  return false
}

type Row = { id: string; name: string; file: string; targetId: string }

const db = new Database(DB, { readonly: true })

const relPlaceholders = REL_TYPES.map(() => "?").join(",")

function idsForName(name: string): Array<{ id: string; file: string; line: number; symbol_type: string }> {
  return db
    .prepare(
      "SELECT s.id AS id, f.relative_path AS file, s.line_start AS line, s.symbol_type AS symbol_type " +
        "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
        "WHERE s.project_id = ? AND s.name = ? ORDER BY s.gravity_score DESC",
    )
    .all(PROJECT, name) as any
}

function cascadePrefix(id: string): string {
  return id.includes(":") ? id.slice(0, id.lastIndexOf(":") + 1) : ""
}

const levelStmtCache = new Map<number, any>()
function levelStmt(n: number) {
  let s = levelStmtCache.get(n)
  if (!s) {
    s = db.prepare(
      "SELECT s.id AS id, s.name AS name, f.relative_path AS file, r.target_symbol_id AS targetId " +
        "FROM brain_relationship r " +
        "JOIN brain_symbol s ON s.id = r.source_symbol_id AND s.project_id = r.project_id " +
        "JOIN brain_file f ON f.id = s.file_id " +
        "WHERE r.project_id = ? AND r.relationship_type IN (" + relPlaceholders + ") " +
        "AND r.target_symbol_id IN (" + new Array(n).fill("?").join(",") + ")",
    )
    levelStmtCache.set(n, s)
  }
  return s
}

const rangeMembersStmt = db.prepare(
  "SELECT id FROM brain_symbol WHERE project_id = ? AND owner_symbol_id >= ? AND owner_symbol_id < ?",
)

export type WalkResult = {
  rootId: string
  dependents: string[]           // symbol ids, insertion order
  direct: number
  depthReached: number
  rowsScanned: number
  expansions: number
  noiseDropped: number
  capped: boolean
}

/** The walk, re-implemented. `withCascade` lets the caller measure how much of the
 *  answer the owner-cascade rule is responsible for, which the tool cannot report. */
export function walk(rootId: string, opts: { withCascade?: boolean; maxDepth?: number } = {}): WalkResult {
  const withCascade = opts.withCascade !== false
  const maxDepth = opts.maxDepth ?? MAX_DEPTH
  const found = new Set<string>()
  const depths = new Map<string, number>()
  const visited = new Set<string>()
  let frontier: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }]
  let direct = 0
  let rowsScanned = 0
  let expansions = 0
  let noiseDropped = 0
  let capped = false
  let depthReached = 0

  while (frontier.length > 0 && !capped) {
    const next: Array<{ id: string; depth: number }> = []
    for (let start = 0; start < frontier.length; start += BATCH) {
      const batch = frontier.slice(start, start + BATCH).filter((e) => !visited.has(e.id))
      if (batch.length === 0) continue
      for (const entry of batch) {
        if (expansions >= EXPANSION_CEILING) {
          capped = true
          break
        }
        visited.add(entry.id)
        expansions++
      }
      if (capped) break
      const targetIds = new Set<string>()
      for (const entry of batch) targetIds.add(entry.id)
      if (withCascade) {
        const ranges = new Map<string, string>()
        for (const entry of batch) ranges.set(cascadePrefix(entry.id), cascadePrefix(entry.id))
        for (const prefix of ranges.values()) {
          for (const m of rangeMembersStmt.all(PROJECT, prefix, prefix + ";") as Array<{ id: string }>) targetIds.add(m.id)
        }
      }
      const flat = [...targetIds]
      const levelDepth = frontier[0]!.depth
      for (let cs = 0; cs < flat.length; cs += 400) {
        const chunk = flat.slice(cs, cs + 400)
        if (chunk.length === 0) continue
        const rows = levelStmt(chunk.length).all(PROJECT, ...REL_TYPES, ...chunk) as Row[]
        rowsScanned += rows.length
        for (const row of rows) {
          if (!row.name || isNoiseSymbolName(row.name)) {
            noiseDropped++
            continue
          }
          if (row.file && isHardNoisePath(row.file)) {
            noiseDropped++
            continue
          }
          if (row.id === rootId) continue
          if (found.has(row.id)) continue
          found.add(row.id)
          depths.set(row.id, levelDepth)
          if (levelDepth === 0) direct++
          if (levelDepth === 0 || levelDepth > depthReached) depthReached = Math.max(depthReached, levelDepth)
          if (levelDepth + 1 < maxDepth) next.push({ id: row.id, depth: levelDepth + 1 })
        }
        if (rowsScanned > SCAN_CEILING) {
          capped = true
          break
        }
      }
      if (capped) break
    }
    frontier = next
  }
  return { rootId, dependents: [...found], direct, depthReached, rowsScanned, expansions, noiseDropped, capped }
}

export { db, idsForName, PROJECT, isHardNoisePath, isNoiseSymbolName }

// ── CLI ───────────────────────────────────────────────────────────────────────
if ((process.argv[1] ?? "").split("/").pop() === "ground-truth.ts") {
  const name = process.argv[2]
  if (!name) {
    console.error("usage: BB_SWEEP_DB=<db> ground-truth.ts <symbolName>")
    process.exit(2)
  }
  const copies = idsForName(name)
  console.log(`name=${name} copies=${copies.length}`)
  for (const c of copies.slice(0, 5)) console.log(`  copy ${c.id} (${c.file}:${c.line})`)
  const pick = copies[0]!
  const w = walk(pick.id)
  console.log(
    `root=${pick.id}\n  dependents=${w.dependents.length} direct=${w.direct} depthReached=${w.depthReached} ` +
      `rowsScanned=${w.rowsScanned} expansions=${w.expansions} noiseDropped=${w.noiseDropped} capped=${w.capped}`,
  )
}
