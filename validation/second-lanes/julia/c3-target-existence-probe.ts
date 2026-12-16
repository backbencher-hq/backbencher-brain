// Does any unexplained target name a symbol the store actually holds? If so, the row is a
// resolver/census question; if not, the target is absent from the indexed population and the
// cause must be a named absence (external/stdlib/macro/decorator/type-parameter/etc.).
import Database from "better-sqlite3"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"
const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: c3-target-existence-probe.ts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true, fileMustExist: true })
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const MARK = ":rel:file:"
function pathFromId(id: string) { const at = id.indexOf(MARK); if (at < 0) return null; const rest = id.slice(at + MARK.length); const c = rest.indexOf(":"); return c > 0 ? rest.slice(0, c) : null }
function isUnexplained(md: any, kind: string) {
  if (md?.localBinding === true || md?.localBinding === 1) return false
  if (md?.isForeignCall === true || md?.ffi === 1 || typeof md?.foreignSymbol === "string") return false
  if (md?.isMacroCall === true) return false
  if (md?.isWhereBound === true) return false
  if (md?.isFieldRead === true || md?.isOperatorMember === true) return false
  if (md?.isExternal === true) return false
  if (md?.isJuliaInclude === true || typeof md?.partPath === "string") return false
  if (md?.isImport === true || md?.importForm !== undefined) return false
  if (kind === "contains" || kind === "extends" || kind === "part_of") return false
  return true
}
const langPaths = new Set((db.prepare("SELECT relative_path p FROM brain_file WHERE language='julia'").all() as any[]).map(r => String(r.p)))
const sym = db.prepare(`SELECT r.relationship_type kind, r.target_external tgt, r.metadata md, r.id rid, f.relative_path p FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE f.language='julia' AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]
const file = (db.prepare(`SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]).filter(r => { const p = pathFromId(r.id); return p != null && langPaths.has(p) }).map(r => ({ ...r, p: pathFromId(r.id) }))
const rows = [...sym, ...file].filter(r => { let md: any = {}; try { md = JSON.parse(r.md || "{}") } catch {}; return isUnexplained(md, r.kind) })
console.log("unexplained rows:", rows.length)
// Build indexes
const names = new Map<string, number>()
for (const r of db.prepare("SELECT name FROM brain_symbol WHERE name IS NOT NULL").all() as any[]) names.set(String(r.name), (names.get(String(r.name)) || 0) + 1)
const qnames = new Set<string>()
for (const r of db.prepare("SELECT qualified_name q FROM brain_symbol WHERE qualified_name IS NOT NULL").all() as any[]) qnames.add(String(r.q))
const leaf = (t: string) => t.includes(".") ? t.slice(t.lastIndexOf(".") + 1) : t
const stats: Record<string, { n: number; exactName: number; leafName: number; qualified: number; dot: number }> = {}
for (const r of rows) {
  let md: any = {}; try { md = JSON.parse(r.md || "{}") } catch {}
  const keys = ["isTypeReference", "isQualifiedReference", "exportForm", "decoratorName", "isBroadcastCall"].filter(k => md[k] !== undefined)
  const label = `${r.kind}|${keys.length ? keys.join(",") : "<none>"}`
  const s = (stats[label] ??= { n: 0, exactName: 0, leafName: 0, qualified: 0, dot: 0 })
  const t = String(r.tgt ?? "")
  s.n++
  if (names.has(t)) s.exactName++
  if (names.has(leaf(t))) s.leafName++
  if (qnames.has(t)) s.qualified++
  if (t.includes(".")) s.dot++
}
for (const [k, v] of Object.entries(stats).sort((a, b) => b[1].n - a[1].n)) console.log(k.padEnd(40), JSON.stringify(v))
// For the plain calls specifically show the matching-name rows
const plain = rows.filter(r => { let md: any = {}; try { md = JSON.parse(r.md || "{}") } catch {}; return r.kind === "calls" && !md.isBroadcastCall })
const matched = plain.filter(r => names.has(String(r.tgt)))
console.log("\nplain calls whose exact target name is in brain_symbol.name:", matched.length, "of", plain.length)
const samples = new Map<string, string[]>()
for (const r of matched) { const s = samples.get(String(r.tgt)) ?? []; if (s.length < 2) s.push(`${r.p} :: ${r.tgt}`); samples.set(String(r.tgt), s) }
console.log([...samples.entries()].slice(0, 40).map(([n, s]) => `${n} (${names.get(n)} symbols): ${s.join(" | ")}`).join("\n"))
db.close()
