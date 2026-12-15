import Database from "better-sqlite3"

/**
 * GO — WHAT WOULD THE ANALYZER HAVE TO RECORD TO TYPE AN `unresolvedReceiver`?
 *
 * ## The population
 *
 * 5,855 unbound Go rows still carry a selector expression. The dominant class is `unresolvedReceiver`:
 * the receiver segment is not a declared field, so the store has no type for it. The lead's constraint
 * is explicit — do NOT attempt a type-inference pass. The question is narrower:
 *
 *     what would the ANALYZER need to record AT EMISSION, the way `typeExpression` fixed the 814?
 *
 * ## Why the analyzer is the right place
 *
 * The analyzer walks the actual syntax tree. At the point it emits `tc.Allow`, it has the enclosing
 * function's parameter list and every `:=`/`var` declaration in scope that tree-sitter can see inside
 * that function body. It does NOT have cross-file type resolution — but it does not need it: a LOCAL
 * variable's type is written in the same function, and a parameter's type is in the same signature.
 *
 * So the question this script answers, from the STORE side, is:
 *
 *   for each undeclared receiver, does the SOURCE FILE contain a declaration of that name with a
 *   determinable type?
 *
 * If yes for most of them, then a one-line `receiverType` at emission is a real fix. If no — because
 * the name is never declared in the file at all, e.g. a range variable or a package-level global
 * declared elsewhere — then emission cannot fix it and we report that honestly.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/post.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// Every declared name with a type, PER FILE (which is what a per-file analyzer can see).
const perFile = new Map<string, Map<string, Set<string>>>() // fid -> name -> types
for (const r of db
  .prepare(
    `SELECT s.file_id fid, s.name n, s.return_type t
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND s.return_type IS NOT NULL AND length(trim(s.return_type)) > 0
        AND s.symbol_type IN ('property','variable','function','method')`,
  )
  .all(pid) as any[]) {
  const fid = String(r.fid), n = String(r.n), t = String(r.t).trim()
  if (!perFile.has(fid)) perFile.set(fid, new Map())
  const m = perFile.get(fid)!
  if (!m.has(n)) m.set(n, new Set())
  m.get(n)!.add(t)
}
const typesByName = new Map<string, Set<string>>()
for (const r of db
  .prepare(
    `SELECT s.name n, s.return_type t FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND s.symbol_type='property' AND s.return_type IS NOT NULL AND length(trim(s.return_type))>0`,
  )
  .all(pid) as any[]) {
  const n = String(r.n), t = String(r.t).trim()
  if (!typesByName.has(n)) typesByName.set(n, new Set())
  typesByName.get(n)!.add(t)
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

type Cls =
  | "receiver_type_in_same_file_UNIQUE"   // the analyzer can emit it: exactly one type in this file
  | "receiver_type_in_same_file_AMBIG"    // several types for the name in this file
  | "receiver_declared_elsewhere_only"    // a project type exists but NOT in this file
  | "receiver_never_declared"             // no declaration anywhere in the project
  | "not_a_selector"

const counts = new Map<Cls, number>()
const samples = new Map<Cls, string[]>()
const bump = (c: Cls, ex?: string) => {
  counts.set(c, (counts.get(c) ?? 0) + 1)
  if (ex) {
    if (!samples.has(c)) samples.set(c, [])
    const a = samples.get(c)!
    if (a.length < 4) a.push(ex)
  }
}

for (const r of rows) {
  const expr = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suffix = "." + leaf
  if (!expr.endsWith(suffix)) { bump("not_a_selector", expr); continue }
  const recv = expr.slice(0, expr.length - suffix.length)
  if (recv.length === 0) { bump("not_a_selector", expr); continue }
  const i = recv.lastIndexOf(".")
  const seg = i < 0 ? recv : recv.slice(i + 1)
  if (!seg || seg.includes("(") || seg.includes(")")) { bump("not_a_selector", expr); continue }

  const local = perFile.get(String(r.fid))?.get(seg)
  if (local && local.size === 1) { bump("receiver_type_in_same_file_UNIQUE", `${expr.padEnd(34)} {${[...local][0]}}`); continue }
  if (local && local.size > 1) { bump("receiver_type_in_same_file_AMBIG", `${expr.padEnd(34)} {${[...local].slice(0, 3).join(" | ")}}`); continue }
  const global = typesByName.get(seg)
  if (global && global.size > 0) { bump("receiver_declared_elsewhere_only", `${expr.padEnd(34)} {${[...global].slice(0, 2).join(" | ")}}`); continue }
  bump("receiver_never_declared", expr)
}

const total = rows.length
console.log(`GO — WHAT EMISSION WOULD NEED TO RECORD (population: ${total} selector rows)`)
console.log("")
const ORDER: Cls[] = [
  "receiver_type_in_same_file_UNIQUE",
  "receiver_type_in_same_file_AMBIG",
  "receiver_declared_elsewhere_only",
  "receiver_never_declared",
  "not_a_selector",
]
for (const c of ORDER) {
  const n = counts.get(c) ?? 0
  console.log(`  ${c.padEnd(34)} ${String(n).padStart(6)}   ${((n / total) * 100).toFixed(1)}%`)
  for (const s of samples.get(c) ?? []) console.log(`      ${s}`)
}
console.log("")
const uniq = counts.get("receiver_type_in_same_file_UNIQUE") ?? 0
console.log(`  A one-line \`receiverType\` at emission could type ${uniq} of ${total} (${((uniq / total) * 100).toFixed(1)}%)`)
console.log("  — those are the rows whose receiver name has EXACTLY ONE typed declaration in the SAME file,")
console.log("    which is what a per-file analyzer can see without any cross-file resolution.")
db.close()
