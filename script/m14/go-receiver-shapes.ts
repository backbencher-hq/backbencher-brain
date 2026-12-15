import Database from "better-sqlite3"

/**
 * GO — CLASSIFY THE `unresolvedReceiver` POPULATION BY WHAT SHAPE THE ANALYZER WOULD NEED.
 *
 * ## Why this is a classification and not a disposition
 *
 * The wired stdlib pass refuses to guess a receiver's type when the receiver segment is not a
 * declared field. That refusal is correct — `x.Foo()` on a parameter has an UNKNOWN type, not a
 * known non-stdlib one — but "unknown" is not the end of the analysis. The receiver in the SOURCE
 * has a shape, and each shape needs a different piece of evidence to become resolvable. Naming those
 * shapes is the receiver-typing evidence base the fleet needs; guessing a type would be the
 * disposition this campaign keeps rejecting.
 *
 * ## The shapes, and what each would need
 *
 * Read from the analyzer's own recorded construct where available, and from the receiver expression
 * where the construct does not say. Every class below is spelled by EVIDENCE the store or the source
 * can carry — none is a name guess.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/fresh.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// Receiver name -> the distinct declared types the project gives that name.
const typesByName = new Map<string, Set<string>>()
for (const r of db.prepare(
  `SELECT s.name n, s.return_type t FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
    WHERE f.project_id=? AND COALESCE(f.language,'')='go' AND s.symbol_type='property'
      AND s.return_type IS NOT NULL AND length(s.return_type)>0`).all(pid) as any[]) {
  const n = String(r.n), t = String(r.t)
  if (!typesByName.has(n)) typesByName.set(n, new Set())
  typesByName.get(n)!.add(t)
}
// Per-file package imports: a receiver segment that is an import is a PACKAGE qualifier.
const importsByFile = new Map<string, Set<string>>()
for (const r of db.prepare(
  `SELECT i.file_id fid, COALESCE(NULLIF(i.imported_as,''), NULLIF(i.imported_name,'')) q
     FROM brain_import i JOIN brain_file f ON f.id=i.file_id
    WHERE f.project_id=? AND COALESCE(f.language,'')='go'`).all(pid) as any[]) {
  const q = String(r.q ?? "")
  if (!q) continue
  const fid = String(r.fid)
  if (!importsByFile.has(fid)) importsByFile.set(fid, new Set())
  importsByFile.get(fid)!.add(q)
}

const rows = db.prepare(
  `SELECT r.id id, r.target_external leaf,
          COALESCE(json_extract(r.metadata,'$.callExpression'),
                   json_extract(r.metadata,'$.selectorText')) expr,
          json_extract(r.metadata,'$.relationshipType') construct,
          sf.id fid, sf.relative_path path, r.line_number ln
     FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id = r.source_symbol_id
     JOIN brain_file  sf ON sf.id = ss.file_id
    WHERE r.project_id = ?
      AND COALESCE(sf.language,'')='go'
      AND r.target_symbol_id IS NULL
      AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
      AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
      AND json_extract(r.metadata,'$.externalReason') IS NULL
      AND COALESCE(json_extract(r.metadata,'$.callExpression'),
                   json_extract(r.metadata,'$.selectorText')) IS NOT NULL`).all(pid) as any[]

type Cls =
  | "receiver_is_package_import"     // `pkg.Leaf` — the qualifier is an import, not a value
  | "receiver_is_call_result"        // `f().Leaf` / `a.b().Leaf` — type is the call's return
  | "receiver_declared_unique"       // receiver name has exactly ONE declared type
  | "receiver_declared_ambiguous"    // several declared types agree on nothing
  | "receiver_undeclared"            // a parameter/local/chained selector — no field row
  | "no_receiver"                    // the expression has no dot at all

const counts = new Map<Cls, number>()
const samples = new Map<Cls, string[]>()
const bump = (c: Cls, ex: string) => {
  counts.set(c, (counts.get(c) ?? 0) + 1)
  if (!samples.has(c)) samples.set(c, [])
  const arr = samples.get(c)!
  if (arr.length < 4) arr.push(ex)
}

for (const r of rows) {
  const expr = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suffix = "." + leaf
  if (!expr.endsWith(suffix)) { bump("no_receiver", expr); continue }
  const recv = expr.slice(0, expr.length - suffix.length)
  if (!recv) { bump("no_receiver", expr); continue }
  // `f().Leaf`, `time.Now().UTC()` chains: the receiver expression contains a call.
  if (recv.includes("(") || recv.includes(")")) { bump("receiver_is_call_result", expr); continue }
  const i = recv.lastIndexOf(".")
  const seg = i < 0 ? recv : recv.slice(i + 1)
  if (!seg) { bump("no_receiver", expr); continue }
  if (importsByFile.get(String(r.fid))?.has(seg)) { bump("receiver_is_package_import", expr); continue }
  const set = typesByName.get(seg)
  if (!set || set.size === 0) { bump("receiver_undeclared", expr); continue }
  if (set.size === 1) { bump("receiver_declared_unique", expr); continue }
  bump("receiver_declared_ambiguous", expr)
}

const total = rows.length
console.log(`GO — receiver-bearing GAP rows: ${total}`)
console.log("")
console.log("WHAT SHAPE EACH NEEDS (all counts are of that class, % of the receiver population):")
const NEEDS: Record<Cls, string> = {
  receiver_is_package_import:
    "ALREADY ANSWERABLE: the qualifier is an import of the file, so `brain_import.is_external` decides externality — this is the pass that already exists (applyGoQualifierExternalDeclaration); its absence here means the qualifier is an IN-MODULE package, so the target is a package member needing the package entity (GO-PACKAGE-ENTITY-DESIGN.md)",
  receiver_is_call_result:
    "NEEDS A RETURN TYPE: the receiver is a CALL, so its type is that call's declared result. The store has `brain_symbol.return_type` on functions/methods — a return-type index would let the resolver type `now.Add(...)` without evaluation",
  receiver_declared_unique:
    "NEEDS NO NEW EVIDENCE: the receiver name has exactly one declared type project-wide, so the field table ALREADY proves it — these are resolvable TODAY by the same pass, and their presence means the pass's ambiguity guard is over-broad for this subset",
  receiver_declared_ambiguous:
    "NEEDS THE CALLING SITE'S TYPE, not the project's: several fields share this name with different types, so only local-scope typing (or a per-file symbol table) can pick the right one",
  receiver_undeclared:
    "NEEDS LOCAL-VARIABLE TYPING: a parameter, `:=` local or chained selector. The declaration is inside a function body and the store carries no local scope at all",
  no_receiver:
    "NOT A RECEIVER QUESTION: no dot in the expression",
}
for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log("")
  console.log(`  ${c}   ${n}  (${((n / total) * 100).toFixed(1)}%)`)
  console.log(`    needs: ${NEEDS[c]}`)
  const ex = samples.get(c) ?? []
  if (ex.length) console.log(`    e.g.: ${ex.join("  ·  ")}`)
}
db.close()
