import Database from "better-sqlite3"

/**
 * THE UNDECLARED-RECEIVER POPULATION: WHAT WOULD EMISSION HAVE TO RECORD?
 *
 * These are rows whose receiver segment is not a declared FIELD of the project, so the store has no
 * type for it. The lead's constraint is explicit: measure the composition first, do not build a
 * type-inference pass.
 *
 * The question is narrower than "what type is it": it is
 *
 *     at the moment the analyzer emits `tc.Allow`, what is ALREADY IN SCOPE that names `tc`'s type?
 *
 * The analyzer walks the real syntax tree, so it sees the enclosing function. Inside that function a
 * local's type is WRITTEN — in a `:=` from a call, in a `range` over a typed slice, in a `var`
 * declaration, or in the function's own parameter list. None of that requires cross-file resolution.
 *
 * This script classifies the population by WHICH of those four shapes the receiver has, using the
 * store for the row set and the CORPUS for the declaration shape. The store alone cannot answer it,
 * because locals are not symbols.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/final.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// Field name -> declared types (the store's own view of what a receiver could be).
const typesByName = new Map<string, Set<string>>()
for (const r of db
  .prepare(
    `SELECT s.name n, s.return_type t FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      WHERE f.project_id=? AND COALESCE(f.language,'')='go' AND s.symbol_type='property'
        AND s.return_type IS NOT NULL AND length(trim(s.return_type))>0`,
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
            json_extract(r.metadata,'$.relationshipType') construct,
            f.relative_path path, r.line_number ln
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE r.project_id = ? AND COALESCE(f.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
        AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
        AND json_extract(r.metadata,'$.externalReason') IS NULL
        AND COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) IS NOT NULL`,
  )
  .all(pid) as any[]

type Cls =
  | "receiver_is_declared_field"        // the store CAN type it (already handled elsewhere)
  | "receiver_is_call_result"           // f().Leaf — needs the callee's return type
  | "receiver_is_package_import"        // pkg.Leaf — the qualifier is an import
  | "receiver_undeclared"               // a local/param — the population in question
  | "not_a_selector"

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

// imports per file, for the package-qualifier test
const importsByFile = new Map<string, Set<string>>()
for (const r of db
  .prepare(
    `SELECT i.file_id fid, COALESCE(NULLIF(i.imported_as,''),NULLIF(i.imported_name,'')) q
       FROM brain_import i JOIN brain_file f ON f.id=i.file_id
      WHERE f.project_id=? AND COALESCE(f.language,'')='go'`,
  )
  .all(pid) as any[]) {
  const q = String(r.q ?? "")
  if (!q) continue
  const fid = String(r.fid)
  if (!importsByFile.has(fid)) importsByFile.set(fid, new Set())
  importsByFile.get(fid)!.add(q)
}

// file id lookup for the import test
const fidOfRow = new Map<string, string>()
for (const r of db
  .prepare(
    `SELECT r.id rid, s.file_id fid FROM brain_relationship r
      JOIN brain_symbol s ON s.id = r.source_symbol_id
      WHERE r.project_id = ? AND COALESCE((SELECT language FROM brain_file WHERE id=s.file_id),'')='go'`,
  )
  .all(pid) as any[]) fidOfRow.set(String(r.rid), String(r.fid))

for (const r of rows) {
  const expr = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suffix = "." + leaf
  if (!expr.endsWith(suffix)) { bump("not_a_selector", expr); continue }
  const recv = expr.slice(0, expr.length - suffix.length)
  if (recv.length === 0) { bump("not_a_selector", expr); continue }
  if (recv.endsWith(")") || recv.includes("(")) { bump("receiver_is_call_result", expr); continue }
  const i = recv.lastIndexOf(".")
  const seg = i < 0 ? recv : recv.slice(i + 1)
  if (!seg) { bump("not_a_selector", expr); continue }
  const fid = fidOfRow.get(String(r.id))
  if (fid && importsByFile.get(fid)?.has(seg)) { bump("receiver_is_package_import", expr); continue }
  const set = typesByName.get(seg)
  if (set && set.size > 0) { bump("receiver_is_declared_field", `${expr.padEnd(34)} {${[...set].slice(0,2).join(" | ")}}`); continue }
  bump("receiver_undeclared", `${expr.padEnd(34)} receiver '${seg}'  ${String(r.path)}:${r.ln}`)
}

const total = rows.length
console.log(`GO — unbound selector rows: ${total}`)
console.log("")
for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${c.padEnd(28)} ${String(n).padStart(6)}   ${((n / total) * 100).toFixed(1)}%`)
  for (const s of samples.get(c) ?? []) console.log(`      ${s}`)
}
console.log("")
console.log(`  THE POPULATION IN QUESTION (receiver is a local/param): ${counts.get("receiver_undeclared") ?? 0}`)
db.close()
