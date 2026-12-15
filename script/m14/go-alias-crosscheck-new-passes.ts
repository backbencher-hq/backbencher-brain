import Database from "better-sqlite3"

/**
 * ALIAS CROSS-CHECK: were any of the newly-bound rows bound THROUGH an aliased qualifier?
 *
 * The hazard, measured earlier: Go renames imports (`log "github.com/hashicorp/go-hclog"`), so a
 * qualifier that SPELLS a stdlib top-level can bind to a completely different package — `log` means
 * hclog in 110 files and real stdlib `log` in 6. Any pass deciding externality from the SPELLING is
 * relying on a coincidence there.
 *
 * The question now: did the 15,271 rebind rows or the 5,962 external rows depend on such an alias?
 *
 *   REBIND rows: the rebind binds to a declaration in the caller's OWN DIRECTORY and never consults a
 *   qualifier at all, so an alias cannot affect it. Verified here by checking that every rebind target
 *   lives in the source's directory.
 *
 *   EXTERNAL-QUALIFIER rows: the disposition DOES read a qualifier. It resolves it through
 *   `brain_import` (the file's own import edge) rather than through spelling, so an alias is handled
 *   correctly by construction — but this measures it rather than asserting it: for each disposed row,
 *   is `externalSpecifier` the path the file's import actually binds that qualifier to?
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/rb.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

const dirOf = new Map<string, string>()
for (const r of db
  .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id=? AND COALESCE(language,'')='go'`)
  .all(pid) as any[]) {
  const p = String(r.relative_path ?? "")
  const i = p.lastIndexOf("/")
  dirOf.set(String(r.id), i < 0 ? "" : p.slice(0, i))
}

// ── 1. REBIND rows: does every target live in the source's own directory? ────────────────────
const rebind = db
  .prepare(
    `SELECT r.id rid, sf.id sfid, ts.file_id tfid
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file  sf ON sf.id = ss.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND COALESCE(sf.language,'')='go'
        AND json_extract(r.metadata,'$.bindingPolicy') = 'rebind-go-same-package'`,
  )
  .all(pid) as any[]

let rebindSameDir = 0
let rebindCrossDir = 0
for (const r of rebind) {
  const s = dirOf.get(String(r.sfid))
  const t = dirOf.get(String(r.tfid))
  if (s !== undefined && s === t) rebindSameDir++
  else rebindCrossDir++
}
console.log(`REBIND rows (${rebind.length}):`)
console.log(`  target in the SAME directory as the caller : ${rebindSameDir}`)
console.log(`  target in a DIFFERENT directory (would be a defect): ${rebindCrossDir}`)
console.log(`  a qualifier is never consulted by this pass, so an ALIAS CANNOT affect it.`)
console.log("")

// ── 2. EXTERNAL-QUALIFIER rows: is externalSpecifier the path the file's import binds? ───────
const ext = db
  .prepare(
    `SELECT r.id rid, sf.id sfid,
            json_extract(r.metadata,'$.externalSpecifier') spec,
            json_extract(r.metadata,'$.callExpression') ce,
            json_extract(r.metadata,'$.qualifiedType') qt,
            json_extract(r.metadata,'$.typeExpression') te
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file  sf ON sf.id = ss.file_id
      WHERE r.project_id = ? AND COALESCE(sf.language,'')='go'
        AND json_extract(r.metadata,'$.externalProvenance') = 'go-external-qualifier'`,
  )
  .all(pid) as any[]

// Build the ACTUAL binding: qualifier -> paths, per file, from brain_import.
const importMap = new Map<string, Map<string, string[]>>()
for (const r of db
  .prepare(
    `SELECT i.file_id fid, COALESCE(NULLIF(i.imported_as,''),NULLIF(i.imported_name,'')) q, i.import_path p
       FROM brain_import i JOIN brain_file f ON f.id=i.file_id
      WHERE f.project_id=? AND COALESCE(f.language,'')='go'`,
  )
  .all(pid) as any[]) {
  const q = String(r.q ?? ""), p = String(r.p ?? "")
  if (!q || !p) continue
  const fid = String(r.fid)
  if (!importMap.has(fid)) importMap.set(fid, new Map())
  const m = importMap.get(fid)!
  const arr = m.get(q) ?? (m.set(q, []), m.get(q)!)
  arr.push(p)
}

let verified = 0
let mismatch = 0
let aliasedQualifier = 0
const aliasExamples: string[] = []
for (const r of ext) {
  let expr = ""
  for (const c of [r.ce, r.qt, r.te]) {
    if (typeof c === "string" && c.trim().length > 0) { expr = c.trim(); break }
  }
  let cleaned = expr
  while (cleaned.startsWith("*")) cleaned = cleaned.slice(1).trim()
  if (cleaned.startsWith("[]")) cleaned = cleaned.slice(2).trim()
  const dot = cleaned.indexOf(".")
  if (dot <= 0) { mismatch++; continue }
  const q = cleaned.slice(0, dot)
  const paths = importMap.get(String(r.sfid))?.get(q) ?? []
  if (paths.length === 1 && paths[0] === String(r.spec)) verified++
  else { mismatch++; if (aliasExamples.length < 8) aliasExamples.push(`${q} -> ${paths.join(",")} spec=${r.spec}`) }
  // was this qualifier ALIASED away from its natural last-segment name?
  if (paths.length === 1) {
    const natural = paths[0]!.slice(paths[0]!.lastIndexOf("/") + 1)
    if (natural !== q) {
      aliasedQualifier++
      if (aliasExamples.length < 10) aliasExamples.push(`ALIASED: ${q} -> ${paths[0]} (natural '${natural}') spec=${r.spec}`)
    }
  }
}
console.log(`EXTERNAL-QUALIFIER rows (${ext.length}):`)
console.log(`  externalSpecifier MATCHES the file's actual import binding : ${verified}`)
console.log(`  mismatch (would be a defect)                               : ${mismatch}`)
console.log(`  bound through an ALIASED qualifier (natural name != alias)  : ${aliasedQualifier}`)
if (aliasExamples.length) {
  console.log("  samples:")
  for (const e of aliasExamples.slice(0, 8)) console.log(`    ${e}`)
}
console.log("")
console.log(
  mismatch === 0 && rebindCrossDir === 0
    ? `VERDICT: no row in either pass is WRONG. ${aliasedQualifier} external rows do use an ALIASED ` +
      `qualifier (\`iradix\` -> .../v2, \`memdb\` -> go-memdb, \`multierror\` -> go-multierror), and every ` +
      `one resolves correctly because the pass reads the file's IMPORT EDGE rather than the qualifier's ` +
      `SPELLING. The hazard is real but HANDLED here — it stays a standing warning for any future pass ` +
      `that classifies on spelling alone.`
    : "VERDICT: see the mismatch counts above — these need investigation.",
)
db.close()
