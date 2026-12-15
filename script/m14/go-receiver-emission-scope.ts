import { readFileSync } from "fs"
import Database from "better-sqlite3"

/**
 * THE 3,195 UNDECLARED RECEIVERS: WHAT IS ALREADY IN SCOPE AT EMISSION?
 *
 * The analyzer walks the real syntax tree, so when it emits `tc.Allow` it is standing inside the
 * function that declares `tc`. Four shapes put a type in scope without any cross-file resolution:
 *
 *   1. RANGE over a typed collection   `for _, tc := range testCases` where testCases is typed
 *   2. SHORT VAR DECL from a call      `parsed, err := client.Parse(...)`
 *   3. VAR DECL with a written type    `var buf bytes.Buffer`
 *   4. TYPED PARAMETER                 `func f(c *Client, ...)`
 *
 * A fifth case — the receiver comes from a struct FIELD reached through a base (`h.lock.Unlock`) — is
 * NOT in scope here; the field's type is declared on the base's type, possibly in another file. Those
 * are counted separately and are not this fix's population.
 *
 * This script reads the CORPUS because the store cannot see locals at all. It reports the share each
 * shape covers, which is what decides whether a one-line `receiverType` is worth writing.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/final.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id
const ROOT = "<corpus-root>/mcp/backbencher-brain/.corpus/nomad/"

const rows = db
  .prepare(
    `SELECT r.id id, r.target_external leaf,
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

type How = "range" | "short_var" | "var_typed" | "param" | "base_field" | "not_found"
const tally = new Map<How, number>()
const ex = new Map<How, string[]>()
const bump = (h: How, s: string) => {
  tally.set(h, (tally.get(h) ?? 0) + 1)
  if (!ex.has(h)) ex.set(h, [])
  const a = ex.get(h)!
  if (a.length < 4) a.push(s)
}

// Group by file so the corpus is read once.
const byFile = new Map<string, Array<{ seg: string; expr: string; ln: number; segIdx: number; depth: number }>>()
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
  byFile.get(path)!.push({ seg, expr, ln: Number(r.ln ?? 0), segIdx: i, depth: (recv.match(/\./g) ?? []).length })
}

const fileCache = new Map<string, string>()
const getSrc = (p: string): string => {
  let s = fileCache.get(p)
  if (s === undefined) {
    try { s = readFileSync(ROOT + p, "utf8") } catch { s = "" }
    fileCache.set(p, s)
  }
  return s
}

let inspected = 0
const MAX_FILES = 220
for (const [path, items] of byFile) {
  if (inspected >= MAX_FILES) break
  inspected++
  const src = getSrc(path)
  if (!src) continue
  for (const it of items) {
    const seg = it.seg
    const e = seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    // a member reached through a base is NOT this fix's population
    if (it.segIdx >= 0) { bump("base_field", `${it.expr.padEnd(32)} ${path}:${it.ln}`); continue }
    if (new RegExp(`\\bfor\\b[^;\\n]*\\b${e}\\b[^;\\n]*:?=\\s*range\\b`).test(src)) {
      bump("range", `${it.expr.padEnd(32)} ${path}:${it.ln}`)
    } else if (new RegExp(`\\b${e}\\s*(?:,\\s*\\w+\\s*)?:=\\s*[A-Za-z_][\\w.]*\\(`).test(src)) {
      bump("short_var", `${it.expr.padEnd(32)} ${path}:${it.ln}`)
    } else if (new RegExp(`\\bvar\\s+${e}\\s+\\*?[A-Za-z_][\\w.\\[\\]]*`).test(src)) {
      bump("var_typed", `${it.expr.padEnd(32)} ${path}:${it.ln}`)
    } else if (new RegExp(`\\b${e}\\s+\\*?[A-Za-z_][\\w.]*(?:\\[\\])?\\s*[,)]`).test(src)) {
      bump("param", `${it.expr.padEnd(32)} ${path}:${it.ln}`)
    } else {
      bump("not_found", `${it.expr.padEnd(32)} ${path}:${it.ln}`)
    }
  }
}

const total = [...tally.values()].reduce((a, b) => a + b, 0)
console.log(`GO — undeclared receivers, ${inspected} files sampled, ${total} rows`)
console.log("")
for (const h of ["range", "short_var", "var_typed", "param", "base_field", "not_found"] as How[]) {
  const n = tally.get(h) ?? 0
  console.log(`  ${h.padEnd(12)} ${String(n).padStart(5)}  ${((n / Math.max(total, 1)) * 100).toFixed(1)}%`)
  for (const s of ex.get(h) ?? []) console.log(`      ${s}`)
}
console.log("")
const inScope = (tally.get("range") ?? 0) + (tally.get("short_var") ?? 0) + (tally.get("var_typed") ?? 0) + (tally.get("param") ?? 0)
console.log(`  RESOLVABLE AT EMISSION (a typed declaration is in the same function): ${inScope} of ${total} (${((inScope / Math.max(total, 1)) * 100).toFixed(1)}%)`)
console.log(`  NOT this fix's population (base-field member): ${tally.get("base_field") ?? 0}`)
db.close()
