import Database from "better-sqlite3"
import { GO_STDLIB_TOP_LEVEL } from "../../src/ast/real-go-analyzer"

/**
 * GO — THE 521 CALL-RESULT RECEIVERS: CAN THE STORE TYPE THEM?
 *
 * ## The shape
 *
 * `now.Add(-10*time.Minute).UnixNano` — the receiver of `.UnixNano` is a CALL, so its type is that
 * call's DECLARED RETURN TYPE. The store already carries `brain_symbol.return_type` on functions and
 * methods, so this is not a type-inference problem: it is a JOIN problem, one hop.
 *
 * ## What this measures, before anything is built
 *
 * For every row whose expression is `X().Leaf`:
 *   - recover the callee name (`X`)
 *   - find every symbol in the project with that name
 *   - how many of them carry a `return_type`?
 *   - is there EXACTLY ONE distinct return type, or do the candidates disagree?
 *
 * The verdict mirrors the rule the Lead settled for the field table: a receiver is usable only when
 * EVERY candidate agrees. Ambiguity is never resolved by picking a winner — that was the defect in
 * the first reconstruction, and it applies one hop out exactly as it did one hop in.
 *
 * ## Expected outcome categories
 *
 *   resolvable_unique    every candidate callee sharing the name declares the SAME return type
 *   resolvable_stdlib    ... and that type is a standard-library type -> DECLARE external
 *   ambiguous_return     candidates declare DIFFERENT return types -> leave alone, count
 *   no_callee            no project symbol carries the callee name
 *   no_return_type       the callee(s) exist but declare no return type (void / constructor)
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/fresh.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// Every callable's declared return type, keyed by name.
const returnsByName = new Map<string, Set<string>>()
for (const r of db
  .prepare(
    `SELECT s.name AS n, s.return_type AS t
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'') = 'go'
        AND s.symbol_type IN ('function','method')
        AND s.return_type IS NOT NULL AND length(trim(s.return_type)) > 0`,
  )
  .all(pid) as any[]) {
  const n = String(r.n), t = String(r.t).trim()
  if (!n) continue
  if (!returnsByName.has(n)) returnsByName.set(n, new Set())
  returnsByName.get(n)!.add(t)
}
// Every callable name (even those with no return type), so a miss is distinguishable.
const callableNames = new Set<string>()
for (const r of db
  .prepare(
    `SELECT DISTINCT s.name AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND s.symbol_type IN ('function','method')`,
  )
  .all(pid) as any[]) callableNames.add(String(r.n ?? ""))

// Project packages by LAST SEGMENT OF THE FILE PATH (qualified_name is bare in Go).
const pkgOfDir = new Map<string, Set<string>>() // package name -> type names declared there
for (const r of db
  .prepare(
    `SELECT rtrim(rtrim(f.relative_path, replace(f.relative_path,'/','')),'/') d,
            s.name n, s.symbol_type st
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND s.symbol_type IN ('struct','interface','type','enum')`,
  )
  .all(pid) as any[]) {
  const d = String(r.d), i = d.lastIndexOf("/")
  const pkg = i < 0 ? d : d.slice(i + 1)
  if (!pkgOfDir.has(pkg)) pkgOfDir.set(pkg, new Set())
  pkgOfDir.get(pkg)!.add(String(r.n))
}

function isStdlibType(declared: string): boolean {
  let t = declared.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  if (t.startsWith("[]") || t.startsWith("map[") || t.startsWith("func(") || t.startsWith("chan ")) return false
  const d = t.indexOf(".")
  if (d < 0) return false
  const first = t.slice(0, d)
  if (first.includes("/")) return false
  return GO_STDLIB_TOP_LEVEL.has(first)
}
/** The java rule: stdlib verdict is untrustworthy when the project declares that package.type. */
function projectOwns(declared: string): boolean {
  let t = declared.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  if (t.startsWith("[]")) t = t.slice(2).trim()
  const d = t.lastIndexOf(".")
  if (d < 0) return false
  const pkg = t.slice(0, d)
  const tn = t.slice(d + 1)
  if (pkg.includes(".") || pkg.includes("/")) return false
  return pkgOfDir.get(pkg)?.has(tn) ?? false
}

const rows = db
  .prepare(
    `SELECT r.id AS id, r.target_external AS leaf,
            COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) AS expr,
            json_extract(r.metadata,'$.relationshipType') AS construct
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file  sf ON sf.id = ss.file_id
      WHERE r.project_id = ? AND COALESCE(sf.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
        AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
        AND json_extract(r.metadata,'$.externalReason') IS NULL
        AND COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) IS NOT NULL`,
  )
  .all(pid) as any[]

type Cls =
  | "not_a_call_receiver"
  | "resolvable_stdlib"
  | "resolvable_project_type"
  | "ambiguous_return"
  | "no_callee_symbol"
  | "callee_has_no_return_type"

const counts = new Map<Cls, number>()
const samples = new Map<Cls, string[]>()
const bump = (c: Cls, ex?: string) => {
  counts.set(c, (counts.get(c) ?? 0) + 1)
  if (ex) {
    if (!samples.has(c)) samples.set(c, [])
    const a = samples.get(c)!
    if (a.length < 5) a.push(ex)
  }
}

const stdlibRows: Array<{ id: string; expr: string; ret: string; callee: string }> = []

for (const r of rows) {
  const expr = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suffix = "." + leaf
  if (!expr.endsWith(suffix)) { bump("not_a_call_receiver"); continue }
  const recv = expr.slice(0, expr.length - suffix.length)
  // A CALL-RESULT receiver is `f(...)` or `x.f(...)`: it ends with a close paren.
  if (!recv.endsWith(")")) { bump("not_a_call_receiver"); continue }
  // Recover the callee: the identifier immediately before the opening paren of the LAST call.
  const open = recv.lastIndexOf("(")
  if (open <= 0) { bump("no_callee_symbol", expr); continue }
  const before = recv.slice(0, open)
  const idm = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(before)
  if (!idm) { bump("no_callee_symbol", expr); continue }
  const callee = idm[1]
  const rets = returnsByName.get(callee)
  if (!rets || rets.size === 0) {
    bump(callableNames.has(callee) ? "callee_has_no_return_type" : "no_callee_symbol", `${expr}  [callee=${callee}]`)
    continue
  }
  if (rets.size > 1) { bump("ambiguous_return", `${expr}  [callee=${callee} -> ${[...rets].join(" | ")}]`); continue }
  const ret = [...rets][0]
  if (!isStdlibType(ret)) { bump("resolvable_project_type", `${expr}  [callee=${callee} -> ${ret}]`); continue }
  if (projectOwns(ret)) { bump("resolvable_project_type", `${expr}  [callee=${callee} -> ${ret} PROJECT-OWNED]`); continue }
  bump("resolvable_stdlib", `${expr}  [callee=${callee} -> ${ret}]`)
  stdlibRows.push({ id: String(r.id), expr, ret, callee })
}

const total = rows.length
console.log(`GO — CALL-RESULT RECEIVERS, WHOLE POPULATION (${total} unbound selector rows)`)
console.log("")
let decl = 0
const ORDER: Cls[] = [
  "resolvable_stdlib",
  "resolvable_project_type",
  "ambiguous_return",
  "no_callee_symbol",
  "callee_has_no_return_type",
  "not_a_call_receiver",
]
for (const c of ORDER) {
  const n = counts.get(c) ?? 0
  console.log(`  ${c.padEnd(26)} ${String(n).padStart(6)}   ${((n / total) * 100).toFixed(1)}%`)
  if (c === "resolvable_stdlib") decl = n
  for (const s of samples.get(c) ?? []) console.log(`      ${s}`)
}
console.log("")
console.log(`  DECLARABLE external (stdlib return type, unambiguously): ${decl}`)
db.close()
