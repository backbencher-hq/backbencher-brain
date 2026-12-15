import { readFileSync } from "fs"
import Database from "better-sqlite3"

/**
 * IS `receiverType` AT EMISSION ACTUALLY ONE LINE? — the distinction that decides the fix.
 *
 * The previous pass showed 86.2% of undeclared receivers have a typed declaration in the SAME
 * FUNCTION. That is necessary but not sufficient: "typed declaration is present" and "the type is
 * READABLE AT THE EMISSION SITE with no further resolution" are different questions — the exact
 * neighbouring-question error this lane has made three times.
 *
 * The analyzer, at the moment it emits `x.Leaf`, can do exactly one of these without new machinery:
 *
 *   DIRECT     the type is written ADJACENT to the declaration of x
 *              `var buf bytes.Buffer` · `func f(c *Client)` · `for _, e := range []T{...}`
 *
 *   ONE_HOP    the type comes from a symbol the analyzer ALREADY has in `symbols`
 *              `x := NewThing(...)` where NewThing's return type is a same-file declaration
 *
 *   CHAINED    the type requires following a variable to its own declaration first
 *              `tc := testCases[0]` then `for _, tc := range testCases` — or a range over a
 *              variable whose type is declared several statements earlier
 *
 * Only DIRECT is genuinely one-line. ONE_HOP is a lookup the analyzer can already do. CHAINED is a
 * small local-type inference and is a different (larger) piece of work.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/final.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id
const ROOT = "<corpus-root>/mcp/backbencher-brain/.corpus/nomad/"

const rows = db
  .prepare(
    `SELECT r.target_external leaf,
            COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) expr,
            f.relative_path path, r.line_number ln
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE r.project_id = ? AND COALESCE(f.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
        AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
        AND COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) IS NOT NULL`,
  )
  .all(pid) as any[]

// Same-file function return types, per file — what the analyzer already holds.
const retByFile = new Map<string, Map<string, string[]>>()
for (const r of db
  .prepare(
    `SELECT f.relative_path p, s.name n, s.return_type t
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND COALESCE(f.language,'')='go'
        AND s.symbol_type IN ('function','method')
        AND s.return_type IS NOT NULL AND length(trim(s.return_type))>0`,
  )
  .all(pid) as any[]) {
  const p = String(r.p)
  if (!retByFile.has(p)) retByFile.set(p, new Map())
  const m = retByFile.get(p)!
  const n = String(r.n)
  if (!m.has(n)) m.set(n, [])
  m.get(n)!.push(String(r.t).trim())
}

type Kind = "DIRECT_var" | "DIRECT_param" | "DIRECT_range_literal" | "ONE_HOP_callee" | "CHAINED" | "none"
const tally = new Map<Kind, number>()
const ex = new Map<Kind, string[]>()
const bump = (k: Kind, s: string) => {
  tally.set(k, (tally.get(k) ?? 0) + 1)
  if (!ex.has(k)) ex.set(k, [])
  const a = ex.get(k)!
  if (a.length < 3) a.push(s)
}

const byFile = new Map<string, Array<{ seg: string; expr: string; ln: number; hasBase: boolean }>>()
for (const r of rows) {
  const expr = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suf = "." + leaf
  if (!expr.endsWith(suf)) continue
  const recv = expr.slice(0, expr.length - suf.length)
  if (!recv || recv.includes("(")) continue
  const i = recv.lastIndexOf(".")
  const seg = i < 0 ? recv : recv.slice(i + 1)
  if (!seg) continue
  const path = String(r.path ?? "")
  if (!byFile.has(path)) byFile.set(path, [])
  byFile.get(path)!.push({ seg, expr, ln: Number(r.ln ?? 0), hasBase: i >= 0 })
}

const srcCache = new Map<string, string>()
const getSrc = (p: string) => {
  let s = srcCache.get(p)
  if (s === undefined) { try { s = readFileSync(ROOT + p, "utf8") } catch { s = "" }; srcCache.set(p, s) }
  return s
}

let inspected = 0
for (const [path, items] of byFile) {
  if (inspected >= 220) break
  inspected++
  const src = getSrc(path)
  if (!src) continue
  const rets = retByFile.get(path)
  for (const it of items) {
    if (it.hasBase) continue // base-field members are not this population
    const e = it.seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const tag = `${it.expr.padEnd(30)} ${path}:${it.ln}`

    // DIRECT: a written type adjacent to the declaration
    if (new RegExp(`\\bvar\\s+${e}\\s+[*\\[]?[A-Za-z_][\\w.]*`).test(src)) { bump("DIRECT_var", tag); continue }
    if (new RegExp(`\\b${e}\\s+\\*?[A-Za-z_][\\w.]*(?:\\[\\])?\\s*[,)]`).test(src) &&
        !new RegExp(`\\b${e}\\s*:=`).test(src)) { bump("DIRECT_param", tag); continue }
    if (new RegExp(`\\brange\\s+[\\[\\]]?(?:\\*?[A-Za-z_][\\w.]*)?\\{`).test(src) ||
        new RegExp(`\\brange\\s+\\[\\]\\s*(?:struct|map|[A-Za-z_])`).test(src)) { bump("DIRECT_range_literal", tag); continue }

    // ONE_HOP: `x := Callee(...)` where Callee's return type is declared in THIS file
    const callMatch = new RegExp(`\\b${e}\\s*(?:,\\s*\\w+\\s*)?:=\\s*([A-Za-z_][\\w.]*)\\(`).exec(src)
    if (callMatch) {
      const callee = callMatch[1]!.split(".").pop()!
      if (rets?.has(callee)) { bump("ONE_HOP_callee", `${tag} callee=${callee} -> ${rets.get(callee)![0]}`); continue }
      bump("CHAINED", `${tag} callee=${callee} (return type not in this file)`); continue
    }
    // CHAINED: range over a variable — its type needs following
    if (new RegExp(`\\brange\\s+${e}\\b`).test(src)) { bump("CHAINED", `${tag} range over variable`); continue }
    bump("none", tag)
  }
}

const total = [...tally.values()].reduce((a, b) => a + b, 0)
console.log(`GO — can emission read the receiver type with no inference? (${total} rows, ${inspected} files)`)
console.log("")
for (const k of ["DIRECT_var", "DIRECT_param", "DIRECT_range_literal", "ONE_HOP_callee", "CHAINED", "none"] as Kind[]) {
  const n = tally.get(k) ?? 0
  console.log(`  ${k.padEnd(22)} ${String(n).padStart(5)}  ${((n / Math.max(total, 1)) * 100).toFixed(1)}%`)
  for (const s of ex.get(k) ?? []) console.log(`      ${s}`)
}
console.log("")
const direct = (tally.get("DIRECT_var") ?? 0) + (tally.get("DIRECT_param") ?? 0) + (tally.get("DIRECT_range_literal") ?? 0)
console.log(`  ONE-LINE (a written type adjacent to the declaration): ${direct} of ${total} (${((direct / Math.max(total, 1)) * 100).toFixed(1)}%)`)
console.log(`  ONE_HOP (callee return type already in the analyzer's symbol table): ${tally.get("ONE_HOP_callee") ?? 0}`)
console.log(`  CHAINED (a small local-type inference — a different, larger piece of work): ${tally.get("CHAINED") ?? 0}`)
db.close()
