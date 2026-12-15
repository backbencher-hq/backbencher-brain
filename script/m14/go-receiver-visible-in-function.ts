import { readFileSync } from "fs"
import Database from "better-sqlite3"

/**
 * GO — CAN THE ANALYZER SEE THE RECEIVER'S TYPE IN THE SAME FUNCTION, EVEN WHEN THE STORE CANNOT?
 *
 * The store-side classification said 3,214 of 5,855 receivers are "never declared" anywhere in
 * `brain_symbol`. That is a statement about the STORE, not about the SOURCE. The example proves it:
 *
 *     testCases := []struct { allowOps []string; ... }{ ... }
 *     for _, tc := range testCases { ... tc.allowOps ... }
 *
 * `tc` is a RANGE VARIABLE whose element type is an ANONYMOUS STRUCT declared inline in the same
 * function. No symbol row will ever carry `allowOps` because it is a field of an unnamed type — and
 * yet the analyzer walking that function body has every fact it needs.
 *
 * So the real question for an emission fix is: how often is the receiver a range/assignment target
 * whose type is written in the SAME FUNCTION? This script reads the CORPUS (not the store) to answer it,
 * because the store cannot.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/post.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id
const ROOT = "<corpus-root>/mcp/backbencher-brain/.corpus/nomad/"

// The receiver names in the never-declared class, with their source file + line.
const rows = db
  .prepare(
    `SELECT r.target_external leaf,
            COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) expr,
            sf.relative_path path, r.line_number ln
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

// Build the store-side "declared anywhere" set to isolate the never-declared rows.
const declared = new Set<string>()
for (const r of db
  .prepare(
    `SELECT DISTINCT s.name n FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      WHERE f.project_id=? AND COALESCE(f.language,'')='go'
        AND s.return_type IS NOT NULL AND length(trim(s.return_type))>0`,
  )
  .all(pid) as any[]) declared.add(String(r.n))

// Sample the never-declared file set, then look for range/assignment declarations of the receiver
// in the enclosing function — a textual probe, because the point is to show the evidence EXISTS.
const fileCache = new Map<string, string[]>()
const byFile = new Map<string, Array<{ seg: string; expr: string; ln: number }>>()
for (const r of rows) {
  const expr = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suf = "." + leaf
  if (!expr.endsWith(suf)) continue
  const recv = expr.slice(0, expr.length - suf.length)
  if (recv.includes("(")) continue
  const i = recv.lastIndexOf(".")
  const seg = i < 0 ? recv : recv.slice(i + 1)
  if (!seg || declared.has(seg)) continue
  const path = String(r.path ?? "")
  if (!byFile.has(path)) byFile.set(path, [])
  byFile.get(path)!.push({ seg, expr, ln: Number(r.ln ?? 0) })
}

type How = "range_over_inline_struct" | "assign_from_call" | "var_with_type" | "param_typed" | "not_found"
const tally = new Map<How, number>()
const examples = new Map<How, string[]>()
const bump = (h: How, ex: string) => {
  tally.set(h, (tally.get(h) ?? 0) + 1)
  if (!examples.has(h)) examples.set(h, [])
  const a = examples.get(h)!
  if (a.length < 3) a.push(ex)
}

const MAX_FILES = 400
let inspected = 0
for (const [path, items] of byFile) {
  if (inspected >= MAX_FILES) break
  inspected++
  let lines = fileCache.get(path)
  if (!lines) {
    try { lines = readFileSync(ROOT + path, "utf8").split("\n") } catch { lines = [] }
    fileCache.set(path, lines)
  }
  const src = lines.join("\n")
  for (const it of items) {
    const seg = it.seg
    // The four shapes an analyzer can resolve from the same function, cheapest first.
    let how: How = "not_found"
    // range X := range Y   |   for _, x := range Y
    const rangeRe = new RegExp(`(?:for\\s+[^;\\n]*\\b${seg}\\b\\s*:?=\\s*range\\b)`)
    // x := call(...)   |   x, err := call(...)
    const assignRe = new RegExp(`\\b${seg}\\s*,\\s*\\w+\\s*:=\\s*[A-Za-z_][\\w.]*\\(|\\b${seg}\\s*:=\\s*[A-Za-z_][\\w.]*\\(`)
    // var x Type   |   x Type
    const varRe = new RegExp(`\\bvar\\s+${seg}\\s+\\*?[A-Za-z_][\\w.\\[\\]]*`)
    // a typed parameter: func f(..., x Type)
    const paramRe = new RegExp(`\\b${seg}\\s+\\*?[A-Za-z_][\\w.]*(?:\\[\\])?\\s*[,)]`)
    if (rangeRe.test(src)) how = "range_over_inline_struct"
    else if (assignRe.test(src)) how = "assign_from_call"
    else if (varRe.test(src)) how = "var_with_type"
    else if (paramRe.test(src)) how = "param_typed"
    bump(how, `${path}:${it.ln}  ${it.expr}  [receiver '${seg}']`)
  }
}

const totalSampled = [...tally.values()].reduce((a, b) => a + b, 0)
console.log(`GO — CAN THE ANALYZER SEE THE RECEIVER TYPE IN-FUNCTION? (${inspected} files sampled, ${totalSampled} never-declared rows)`)
console.log("")
for (const [h, n] of [...tally.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${h.padEnd(26)} ${String(n).padStart(5)}  ${((n / Math.max(totalSampled, 1)) * 100).toFixed(1)}%`)
  for (const e of examples.get(h) ?? []) console.log(`      ${e}`)
}
console.log("")
const found = totalSampled - (tally.get("not_found") ?? 0)
console.log(`  receiver declaration visible in the same file: ${found} of ${totalSampled} (${((found / Math.max(totalSampled, 1)) * 100).toFixed(1)}%)`)
console.log("  These are rows the STORE calls 'never declared' and the ANALYZER can settle without cross-file work.")
db.close()
