// validation/tools/bb_doc/work/perf/verify-types-parity.ts
//
// GATE — the parameter-kind answer must be IDENTICAL to the query it replaced.
//
// `symbolTypesWithParameters` decides whether a symbol with no stored parameter
// list is a GAP the document must name, or the expected shape of its kind. It used
// to answer with one unindexed aggregate (`SELECT DISTINCT lower(symbol_type) …
// parameters IS NOT NULL AND trim(parameters)<>''` — a full table scan, measured
// 84.1 s on the reference store). It now answers with a covering-index kind scan
// plus one indexed probe per kind.
//
// An optimisation of a decision is only an optimisation if the decision is the
// same. This gate reads both answers off the SAME index and refuses if they differ
// by a single kind — and it has a `--selftest` mode that proves it can fail, by
// running the same comparison against a deliberately wrong answer.
//
// Usage:
//   BB_DATA_DIR=.bb-data BB_NO_AUTO_REFRESH=1 npx tsx \
//     validation/tools/bb_doc/work/perf/verify-types-parity.ts [--selftest]
import { readdirSync } from "node:fs"
import path from "node:path"

type Answer = { kinds: string[]; ms: number }

/** THE ORIGINAL. Kept verbatim: it is the definition of correct for this gate. */
function legacy(raw: any, projectId: string): Answer {
  const started = performance.now()
  const rows = raw.prepare(
    `SELECT DISTINCT lower(symbol_type) t FROM brain_symbol
     WHERE project_id=? AND parameters IS NOT NULL AND trim(parameters)<>''`,
  ).all(projectId) as any[]
  return { kinds: rows.map((row) => String(row.t)).sort(), ms: performance.now() - started }
}

/** THE SHIPPED IMPLEMENTATION. Mirrors src/intelligence/documentation/doc-engine.ts. */
function current(raw: any, projectId: string): Answer {
  const started = performance.now()
  const kinds = raw.prepare(
    `SELECT DISTINCT symbol_type t FROM brain_symbol WHERE project_id=?`,
  ).all(projectId) as any[]
  const probe = raw.prepare(
    `SELECT 1 AS hit FROM brain_symbol
     WHERE project_id=? AND symbol_type=? AND parameters IS NOT NULL AND parameters<>'' LIMIT 1`,
  )
  const withParameters: string[] = []
  for (const row of kinds) {
    const kind = String(row.t ?? "")
    if (probe.get(projectId, kind)) withParameters.push(kind.toLowerCase())
  }
  return { kinds: withParameters.sort(), ms: performance.now() - started }
}

async function main(): Promise<void> {
  const selftest = process.argv.includes("--selftest")
  // node:sqlite is not used here on purpose: the gate must open the SAME reader the
  // engine opens, so it imports better-sqlite3 through the project the same way.
  const Database = (await import("better-sqlite3")).default as any
  const dataDir = process.env.BB_DATA_DIR
  if (!dataDir) {
    console.error("REFUSED: BB_DATA_DIR is required — this gate compares two answers over one real index, not a guess.")
    process.exitCode = 1
    return
  }
  const projectId = process.env.BB_PROJECT_ID
    ?? (() => {
      // The project id is a hash of the absolute project path, and a measurement
      // store holds exactly one. Anything else must be named, not guessed.
      const dirs = readdirSync(path.join(dataDir, "projects"))
      if (dirs.length !== 1) throw new Error(`BB_PROJECT_ID is required: ${dirs.length} projects in ${dataDir}/projects`)
      return dirs[0]
    })()
  const dbPath = path.join(dataDir, "projects", projectId, "brain.db")
  const raw = new Database(dbPath, { readonly: true, fileMustExist: true })

  const shipped = current(raw, projectId)
  // The legacy full scan is the expensive one; it is the point of the gate that it
  // still runs so the comparison is against a real answer.
  const original = selftest ? { kinds: [...shipped.kinds, "selftest-poison"], ms: 0 } : legacy(raw, projectId)

  const same = shipped.kinds.length === original.kinds.length
    && shipped.kinds.every((kind, index) => kind === original.kinds[index])

  console.log(`project: ${projectId}`)
  console.log(`legacy:  ${original.kinds.join(",")} (${original.ms.toFixed(0)} ms)`)
  console.log(`current: ${shipped.kinds.join(",")} (${shipped.ms.toFixed(0)} ms)`)
  console.log(`speedup: ${(original.ms / Math.max(1, shipped.ms)).toFixed(1)}x`)
  raw.close()

  if (selftest) {
    // In selftest the answers are FORCED to disagree; a gate that cannot notice is
    // not a gate, so "GREEN" here is the failure.
    if (same) {
      console.error("SELFTEST FAILED: the comparison reported the planted difference as equal")
      process.exitCode = 1
      return
    }
    console.log("SELFTEST PASSED: a planted difference is reported as a difference")
    return
  }
  if (!same) {
    console.error(`MISMATCH: the shipped answer differs from the query it replaced`)
    console.error(`  only in legacy:  ${original.kinds.filter((k) => !shipped.kinds.includes(k)).join(",") || "(none)"}`)
    console.error(`  only in current: ${shipped.kinds.filter((k) => !original.kinds.includes(k)).join(",") || "(none)"}`)
    process.exitCode = 1
    return
  }
  console.log("PARITY: identical kind set — the optimisation changed the cost, not the answer")
}

main().catch((error) => {
  console.error(`gate failed: ${error?.message ?? String(error)}`)
  process.exitCode = 1
})
