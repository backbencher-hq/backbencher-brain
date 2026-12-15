// Lead instrument: criterion-2 reason coverage, using the CANONICAL taxonomy imports
// (same functions denominator.ts uses), so nothing is re-spelled here.
import Database from "better-sqlite3"
import fs from "node:fs"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { isByDesignPolicy } from "../../../src/ast/binding-policy-taxonomy"

const MARK = ":rel:file:"
const TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
function pathFromFileLevelId(id: string): string | null {
  const at = id.indexOf(MARK); if (at < 0) return null
  const rest = id.slice(at + MARK.length)
  const tail = TAIL.exec(rest); if (!tail) return null
  const before = rest.slice(0, tail.index)
  const c = before.indexOf(":"); if (c <= 0) return null
  return before.slice(0, c)
}
function parse(md: string | null): any { if (!md) return null; try { return JSON.parse(md) } catch { return null } }
function isExternal(md: string | null): boolean {
  const p = parse(md); if (!p) return false
  const v = p?.isExternalTarget
  return v === true || v === 1 || v === "true" || v === "1" || p?.bindingPolicy === "declared-external"
}
function policyOf(md: string | null): string | null {
  const p = parse(md); return p ? (p.bindingPolicy ?? null) : null
}
const stores: Record<string,string> = {
  'protobuf': '.tmp-s2-protobuf', 'graphql': '.tmp-s2-graphql', 'solidity': '.tmp-un3/solidity',
  'lua': '.tmp-s2-lua', 'php': '.tmp-s2-php', 'clojure': '.tmp-s2-clj-restore',
  'erlang': '.tmp-erlang-first', 'julia': '.tmp-julia', 'objective-c': '.tmp-objc',
  'scala': '.tmp-small-langs/bb-data-scala',
}
for (const [lang, root] of Object.entries(stores)) {
  const projDir = root + '/projects'
  let dbp: string | null = null
  for (const p of fs.readdirSync(projDir)) {
    const f = projDir + '/' + p + '/brain.db'
    if (fs.existsSync(f) && (!dbp || fs.statSync(f).size > fs.statSync(dbp).size)) dbp = f
  }
  const db = new Database(dbp!, { readonly: true })
  const langOf = new Map<string,string>((db.prepare('SELECT relative_path p, language l FROM brain_file').all() as any[]).map(r => [r.p, r.l]))
  const languageOf = (p: string) => langOf.get(p) ?? detectLanguageFromPath(p) ?? '<unrouted>'
  const symPath = new Map<string,string>()
  for (const r of db.prepare("SELECT s.id sid, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id").all() as any[]) symPath.set(r.sid, r.p)
  const rows = db.prepare("SELECT id, metadata md, target_symbol_id tgt, source_symbol_id sid, relationship_type kind FROM brain_relationship").all() as any[]
  const c = { edges: 0, resolved: 0, external: 0, extWithReason: 0, byDesign: 0, bdWithPolicy: 0, residual: 0, gap: 0, gapUnexplained: 0 }
  for (const r of rows) {
    const p = r.sid != null ? symPath.get(r.sid) : pathFromFileLevelId(r.id)
    if (!p || languageOf(p) !== lang) continue
    c.edges++
    c.resolved++
    if (r.tgt != null) continue // resolved
    c.resolved--
    if (isExternal(r.md)) {
      c.external++
      if (parse(r.md)?.externalReason != null) c.extWithReason++
    } else {
      const pol = policyOf(r.md)
      if (pol && isByDesignPolicy(pol)) { c.byDesign++; if (pol != null) c.bdWithPolicy++ }
    }
    // gap: neither external nor by-design
    if (!isExternal(r.md)) {
      const pol = policyOf(r.md)
      if (!(pol && isByDesignPolicy(pol))) {
        if (pol != null && pol !== "") c.residual++
        else { c.gap++; if (parse(r.md)?.externalReason == null) c.gapUnexplained++ }
      }
    }
  }
  // fixed ordering bug: recompute resolved cleanly
  c.resolved = c.edges - c.external - c.byDesign - c.residual - c.gap
  console.log(lang.padEnd(13), JSON.stringify(c))
  db.close()
}
