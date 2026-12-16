#!/usr/bin/env -S npx tsx
/**
 * PYTHON receiver-root refusal — DRY-RUN by default; `--apply` writes the store you name.
 *
 * The rule and its evidence live in `src/ast/python-receiver-root-refusal.ts`. This script is the
 * operator entry point: it reports the BEFORE/AFTER bindingBasis census and every row's outcome,
 * and applies the refusal only when `--apply` is given.
 *
 * USAGE
 *   npx tsx script/m14/python-receiver-root-refusal.ts --db <store.db> [--corpus <dir>]
 *   npx tsx script/m14/python-receiver-root-refusal.ts --db <store.db> [--corpus <dir>] --apply
 *
 * SAFETY
 *   - Without `--apply` the store is opened READ-ONLY and nothing is written (the default).
 *   - `--apply` refuses a store with an active `.index.lock`, and refuses the LIVE store under
 *     `.tmp-py-lane/bb-head/` unless `--allow-live` is passed explicitly.
 *   - The refusing store is never touched by this script's own default: `--db` is required.
 */
import Database from "better-sqlite3"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { applyPythonReceiverRootRefusal, deriveRoot } from "../../src/ast/python-receiver-root-refusal"

const argv = process.argv.slice(2)
const argOf = (name: string): string | undefined => {
  const eq = argv.find((a) => a.startsWith(`${name}=`))
  if (eq) return eq.slice(name.length + 1)
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}
const APPLY = argv.includes("--apply")
const ALLOW_LIVE = argv.includes("--allow-live")
const JSON_MODE = argv.includes("--json")
const dbArg = argOf("--db")

if (!dbArg) {
  console.error("usage: python-receiver-root-refusal.ts --db <store.db> [--corpus <dir>] [--apply] [--allow-live] [--json]")
  process.exit(2)
}
const dbPath = resolve(dbArg)
if (!existsSync(dbPath)) {
  console.error(`no store at ${dbPath}`)
  process.exit(2)
}
const LIVE_MARKER = `${join(".tmp-py-lane", "bb-head")}/`
if (APPLY && dbPath.includes(LIVE_MARKER) && !ALLOW_LIVE) {
  console.error(
    `refusing --apply on ${dbPath}: it looks like the LIVE store. Run on a copy, or pass --allow-live.`,
  )
  process.exit(2)
}
if (APPLY && existsSync(join(dirname(dbPath), ".index.lock"))) {
  console.error(`refusing --apply: ${join(dirname(dbPath), ".index.lock")} exists (index in flight)`)
  process.exit(2)
}

const db = new Database(dbPath, APPLY ? {} : { readonly: true })
db.pragma("busy_timeout = 30000")
const projectIds = (db.prepare(`SELECT DISTINCT project_id AS p FROM brain_relationship`).all() as any[]).map(
  (r) => String(r.p),
)
if (projectIds.length !== 1) {
  console.error(`expected exactly one project in the store, found ${projectIds.length}`)
  process.exit(2)
}
const projectId = projectIds[0]!

const corpusArg = argOf("--corpus")
const corpus = corpusArg ? resolve(corpusArg) : deriveRoot(db, projectId)
if (!corpus) {
  console.error("cannot derive the corpus root from the store; pass --corpus <dir>")
  process.exit(2)
}

interface Census {
  resolved: number
  byBasis: Record<string, number>
  r1: number
  r1Dotted: number
  r1Wrong: number
  r1Right: number
  r1Remaining: number
}
const census = (): Census => {
  const resolved = Number(
    (db.prepare(`SELECT COUNT(*) n FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NOT NULL`).get(projectId) as any).n,
  )
  const byBasis: Record<string, number> = {}
  for (const r of db
    .prepare(
      `SELECT COALESCE(json_extract(metadata, '$.bindingBasis'), '(none)') b, COUNT(*) n
         FROM brain_relationship
        WHERE project_id = ? AND target_symbol_id IS NOT NULL
        GROUP BY 1
        ORDER BY n DESC`,
    )
    .all(projectId) as any[]) {
    byBasis[String(r.b)] = Number(r.n)
  }
  const r1 = Number(
    (db
      .prepare(
        `SELECT COUNT(*) n FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_file sf ON sf.id = ss.file_id
          WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL
            AND COALESCE(sf.language, '') = 'python'
            AND json_extract(r.metadata, '$.bindingBasis') = 'r1-qualified-name'`,
      )
      .get(projectId) as any).n,
  )
  const r1Dotted = Number(
    (db
      .prepare(
        `SELECT COUNT(*) n FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_file sf ON sf.id = ss.file_id
          WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL
            AND COALESCE(sf.language, '') = 'python'
            AND json_extract(r.metadata, '$.bindingBasis') = 'r1-qualified-name'
            AND instr(json_extract(r.metadata, '$.qualified'), '.') > 0`,
      )
      .get(projectId) as any).n,
  )
  const wrongFile = resolve("validation/python-lane/out/r1-receiver-wrong.txt")
  const allFile = resolve("validation/python-lane/out/r1-all-suspects.txt")
  let wrongKeys = new Set<string>()
  let rightKeys = new Set<string>()
  if (existsSync(wrongFile) && existsSync(allFile)) {
    const keyOf = (l: string): string => {
      const p = l.split(" | ")
      return `${(p[1] ?? "").trim()}\0${(p[2] ?? "").trim().split(" -> ")[0]}`
    }
    wrongKeys = new Set(readFileSync(wrongFile, "utf8").split("\n").filter(Boolean).map(keyOf))
    const allKeys = new Set(readFileSync(allFile, "utf8").split("\n").filter(Boolean).map(keyOf))
    for (const k of allKeys) if (!wrongKeys.has(k)) rightKeys.add(k)
  }
  const r1Rows = db
    .prepare(
      `SELECT r.id, json_extract(r.metadata, '$.qualified') q, sf.relative_path sp, r.line_number ln
         FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
        WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'python'
          AND json_extract(r.metadata, '$.bindingBasis') = 'r1-qualified-name'`,
    )
    .all(projectId) as any[]
  let wrong = 0
  let right = 0
  for (const r of r1Rows) {
    const k = `${String(r.q ?? "").trim()}\0${String(r.sp)}:${String(r.ln)}`
    if (wrongKeys.has(k)) wrong++
    else if (rightKeys.has(k)) right++
  }
  return {
    resolved,
    byBasis,
    r1,
    r1Dotted,
    r1Wrong: wrong,
    r1Right: right,
    r1Remaining: r1,
  }
}

const before = census()
const result = applyPythonReceiverRootRefusal(db, projectId, {
  apply: APPLY,
  corpusRoot: corpus,
})
const after = APPLY ? census() : before

const out = {
  db: dbPath,
  corpus,
  mode: APPLY ? "apply" : "dry-run",
  before,
  result,
  after,
}
if (JSON_MODE) {
  console.log(JSON.stringify(out, null, 2))
} else {
  console.log(`db: ${dbPath}`)
  console.log(`corpus: ${corpus}`)
  console.log(`mode: ${out.mode}`)
  console.log(`\nBEFORE`)
  console.log(`  resolved: ${before.resolved}  r1-qualified-name: ${before.r1} (dotted ${before.r1Dotted})`)
  console.log(`  receiver-root audit in store: wrong ${before.r1Wrong}, right ${before.r1Right}`)
  console.log(`\nRESULT`)
  console.log(`  scanned ${result.scanned} · kept ${result.kept} (type-match ${result.keptTypeMatch}, module-root ${result.keptModuleRoot}, same-file ${result.keptSameFile})`)
  console.log(`  withdrawn ${result.withdrawn} (type-mismatch ${result.withdrawnTypeMismatch}, no-class-owner ${result.withdrawnNoClassOwner}, unknown-receiver ${result.withdrawnUnknownReceiver})`)
  console.log(`  skipped-not-applicable ${result.skippedNotApplicable}`)
  if (APPLY) {
    console.log(`\nAFTER`)
    console.log(`  resolved: ${after.resolved}  r1-qualified-name: ${after.r1} (dotted ${after.r1Dotted})`)
    console.log(`  receiver-root audit rows still bound: wrong ${after.r1Wrong}, right ${after.r1Right}`)
    console.log(`\nby bindingBasis (before -> after):`)
    for (const b of Object.keys(after.byBasis).sort()) {
      const b0 = before.byBasis[b] ?? 0
      const b1 = after.byBasis[b] ?? 0
      if (b0 !== b1 || b1 > 0) console.log(`  ${b.padEnd(36)} ${String(b0).padStart(6)} -> ${String(b1).padStart(6)}`)
    }
  } else {
    console.log("\n(read-only: pass --apply to write the refusal)")
  }
}
