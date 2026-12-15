import Database from "better-sqlite3"
import { GO_STDLIB_TOP_LEVEL } from "../../src/ast/real-go-analyzer"

/**
 * IS THE SAME-FILE DISCRIMINATOR SOUND, OR IS IT THE JAVA DEFECT IN REVERSE?
 *
 * The discriminator narrowed 847 rows by "exactly one project-wide candidate is declared in this
 * file". That reasoning has a hole and it is the same hole the java lane found, mirrored:
 *
 *   - Java refused on a PREFIX that did not own the target (namespace suffix != ownership).
 *   - Here, a DECLARATION IN THE FILE does not own the receiver either. The receiver is often
 *     `base.field`, and `field` belongs to `base`'s TYPE, which is declared wherever that type is —
 *     not necessarily this file. If this file happens to declare an unrelated symbol named `field`,
 *     the narrowing attributes it that type and is WRONG.
 *
 * So the narrowing is sound only when the receiver is a BARE identifier used as a value in this
 * file's own scope (`l.Unlock` where `l` is a local of this file), and unsound when the receiver is
 * `X.Y` — there `Y` is a member of X's type, and a same-named declaration in the file is a
 * coincidence until proven otherwise.
 *
 * This script splits the 847 accordingly and reports both halves, so the implementable population is
 * the SOUND half only.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/fresh.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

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
const typesByName = new Map<string, Set<string>>()
for (const [n, l] of decls) typesByName.set(n, new Set(l.map((d) => d.t)))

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

let bareTotal = 0, bareNarrowed = 0, bareStdlib = 0
let selTotal = 0, selNarrowed = 0, selStdlib = 0
const bareEx: string[] = []
const selEx: string[] = []

for (const r of rows) {
  const expr = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suffix = "." + leaf
  if (!expr.endsWith(suffix)) continue
  const recv = expr.slice(0, expr.length - suffix.length)
  if (recv.includes("(")) continue
  const i = recv.lastIndexOf(".")
  const seg = i < 0 ? recv : recv.slice(i + 1)
  const set = typesByName.get(seg)
  if (!set || set.size < 2) continue

  // BARE receiver: the segment IS the whole receiver (`l.Unlock`).
  // SELECTOR receiver: the segment is a MEMBER of a base (`h.lock.Unlock`) — same-file ownership of
  // `lock` does NOT establish that `h.lock` is the type this file declares.
  const isBare = i < 0
  const local = (decls.get(seg) ?? []).filter((d) => d.fid === String(r.fid))
  const localTypes = new Set(local.map((d) => d.t))

  if (isBare) {
    bareTotal++
    if (localTypes.size === 1) {
      bareNarrowed++
      const only = [...localTypes][0]
      if (isStdlib(only)) { bareStdlib++; if (bareEx.length < 6) bareEx.push(`${expr.padEnd(32)} -> ${only}`) }
    }
  } else {
    selTotal++
    if (localTypes.size === 1) {
      selNarrowed++
      const only = [...localTypes][0]
      if (isStdlib(only)) { selStdlib++; if (selEx.length < 6) selEx.push(`${expr.padEnd(32)} -> ${only} (UNSOUND: member of a base)`) }
    }
  }
}

console.log("SOUNDNESS SPLIT OF THE SAME-FILE DISCRIMINATOR")
console.log("")
console.log(`  BARE receiver  ('l.Unlock')      ambiguous rows: ${bareTotal}`)
console.log(`    narrowed to one type in-file:              ${bareNarrowed}`)
console.log(`    ... stdlib -> DECLARABLE:                  ${bareStdlib}`)
for (const e of bareEx) console.log(`      ${e}`)
console.log("")
console.log(`  SELECTOR receiver ('h.lock.Unlock') ambiguous rows: ${selTotal}`)
console.log(`    narrowed to one type in-file:              ${selNarrowed}`)
console.log(`    ... stdlib, but UNSOUND by this rule:      ${selStdlib}`)
for (const e of selEx) console.log(`      ${e}`)
console.log("")
console.log("  The second block is the java defect mirrored: a declaration in the FILE does not own a")
console.log("  member reached through a BASE variable. Only the bare half may be implemented.")
db.close()
