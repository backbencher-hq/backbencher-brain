import Database from "better-sqlite3"
import { GO_STDLIB_TOP_LEVEL } from "../../src/ast/real-go-analyzer"

/**
 * GO — CAN THE SAME-FILE ASSIGNMENT DISCRIMINATE AN AMBIGUOUS RECEIVER?
 *
 * ## The question
 *
 * 2,045 rows have a receiver name the project declares MORE THAN ONE type for. The java lane's answer
 * to the equivalent problem was "the calling site's type". The cheapest possible version of that is
 * same-file evidence: if the calling file contains exactly ONE assignment/declaration of that name
 * whose type is determinable, that IS the calling site's type — no type inference required.
 *
 * ## What "determinable from the same file" means here, concretely
 *
 *   1. the file declares exactly one symbol (property/variable) with that name, OR
 *   2. among the project-wide candidates, exactly ONE is declared IN THIS FILE
 *
 * Both are pure store facts. Neither guesses.
 *
 * ## The rule this must uphold
 *
 * A same-file declaration narrows the candidate set — it does not license picking a type when two
 * candidates remain. If the file declares the name twice with different types, that is still
 * ambiguous and stays refused.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/fresh.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// name -> every declared (fileId, type) pair project-wide
const decls = new Map<string, Array<{ fid: string; t: string }>>()
for (const r of db
  .prepare(
    `SELECT s.name n, s.return_type t, s.file_id fid
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND s.symbol_type IN ('property','variable')
        AND s.return_type IS NOT NULL AND length(trim(s.return_type)) > 0`,
  )
  .all(pid) as any[]) {
  const n = String(r.n)
  if (!decls.has(n)) decls.set(n, [])
  decls.get(n)!.push({ fid: String(r.fid), t: String(r.t).trim() })
}

// name -> the SET of distinct types, for the ambiguity test
const typesByName = new Map<string, Set<string>>()
for (const [n, list] of decls) typesByName.set(n, new Set(list.map((d) => d.t)))

function isStdlib(t: string): boolean {
  let x = t.trim()
  while (x.startsWith("*")) x = x.slice(1).trim()
  if (x.startsWith("[]") || x.startsWith("map[") || x.startsWith("func(") || x.startsWith("chan ")) return false
  const d = x.indexOf(".")
  if (d < 0) return false
  const first = x.slice(0, d)
  if (first.includes("/")) return false
  return GO_STDLIB_TOP_LEVEL.has(first)
}

const rows = db
  .prepare(
    `SELECT r.id id, r.target_external leaf,
            COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) expr,
            sf.id fid
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file  sf ON sf.id = ss.file_id
      WHERE r.project_id = ? AND COALESCE(sf.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
        AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
        AND COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) IS NOT NULL`,
  )
  .all(pid) as any[]

let ambiguous = 0
let narrowedToOne = 0
let narrowedStdlib = 0
let stillAmbiguous = 0
let noSameFileDecl = 0
const examples: string[] = []

for (const r of rows) {
  const expr = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suffix = "." + leaf
  if (!expr.endsWith(suffix)) continue
  const recv = expr.slice(0, expr.length - suffix.length)
  if (recv.endsWith(")") || recv.includes("(")) continue // call-result receivers handled separately
  const i = recv.lastIndexOf(".")
  const seg = i < 0 ? recv : recv.slice(i + 1)
  const set = typesByName.get(seg)
  if (!set || set.size < 2) continue // only the AMBIGUOUS population
  ambiguous++

  // The same-file narrowing: candidates declared in THIS file.
  const local = (decls.get(seg) ?? []).filter((d) => d.fid === String(r.fid))
  const localTypes = new Set(local.map((d) => d.t))
  if (localTypes.size === 0) { noSameFileDecl++; continue }
  if (localTypes.size === 1) {
    narrowedToOne++
    const only = [...localTypes][0]
    if (isStdlib(only)) {
      narrowedStdlib++
      if (examples.length < 8) examples.push(`${expr.padEnd(34)} -> ${only} (narrowed from ${set.size} project-wide)`)
    }
  } else stillAmbiguous++
}

console.log("GO — SAME-FILE DISCRIMINATOR ON THE AMBIGUOUS RECEIVERS")
console.log("")
console.log(`  ambiguous receiver rows examined: ${ambiguous}`)
console.log(`    narrowed to ONE type by a same-file declaration: ${narrowedToOne}`)
console.log(`      ... and that type is stdlib (DECLARABLE):      ${narrowedStdlib}`)
console.log(`      ... and that type is not stdlib:               ${narrowedToOne - narrowedStdlib}`)
console.log(`    file has NO declaration of the name:             ${noSameFileDecl}`)
console.log(`    file declares it MORE THAN ONCE (still ambiguous): ${stillAmbiguous}`)
if (examples.length) {
  console.log("")
  console.log("  samples of the narrowed-and-stdlib rows:")
  for (const e of examples) console.log("   ", e)
}
console.log("")
console.log(
  `  VERDICT: the same-file discriminator proves ${narrowedToOne} of ${ambiguous} ` +
    `(${((narrowedToOne / Math.max(ambiguous, 1)) * 100).toFixed(1)}%), of which ${narrowedStdlib} are declarable external.`,
)
db.close()
