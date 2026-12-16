import Database from "better-sqlite3"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"
const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: c3-shapes-probe.ts <brain.db>"); process.exit(2) }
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
const sym = db.prepare(`SELECT r.relationship_type kind, r.target_external tgt, r.metadata md, f.relative_path p FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE f.language='julia' AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]
const file = (db.prepare(`SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]).filter(r => { const p = pathFromId(r.id); return p != null && langPaths.has(p) }).map(r => ({ ...r, p: pathFromId(r.id) }))
const rows = [...sym, ...file].filter(r => { let md: any = {}; try { md = JSON.parse(r.md || "{}") } catch {}; return isUnexplained(md, r.kind) })
// All metadata keys present in the unexplained population
const keys: Record<string, number> = {}
for (const r of rows) { let md: any = {}; try { md = JSON.parse(r.md || "{}") } catch {}; for (const k of Object.keys(md)) keys[k] = (keys[k] || 0) + 1 }
console.log("metadata keys in unexplained:", Object.entries(keys).sort((a, b) => b[1] - a[1]))
// isTypeConstruction presence
const ctor = rows.filter(r => { let md: any = {}; try { md = JSON.parse(r.md || "{}") } catch {}; return md.isTypeConstruction === true })
console.log("isTypeConstruction rows:", ctor.length, ctor.slice(0, 5).map(r => `${r.kind} ${r.tgt} @ ${r.p}`))
// exports.jl rows in store
const ej = db.prepare("SELECT COUNT(*) c FROM brain_relationship r WHERE r.relationship_type='exports' AND r.id LIKE ?").get("%exports.jl%") as any
console.log("store exports rows from exports.jl:", ej.c)
const ejTargets = db.prepare("SELECT target_external t FROM brain_relationship r WHERE r.relationship_type='exports' AND r.id LIKE ?").all("%exports.jl%") as any[]
console.log("exports.jl targets sample:", ejTargets.slice(0, 10).map(x => x.t).join(", "))
console.log("does exports.jl target list contain cglobal/redirect_stderr/isdefinedglobal:", ["cglobal","redirect_stderr","isdefinedglobal","fieldtype","has_free_typevars"].map(n => `${n}:${ejTargets.some(x => x.t === n)}`).join(" "))
db.close()
