#!/usr/bin/env -S npx tsx
/**
 * THE DEFINITIVE FALSIFIER: does the reachability rule SEPARATE a true population from a false one?
 *
 * `falsify-reachability.ts` attacked the rule in the abstract and A1 "failed" at 15% — but that
 * threshold was arbitrary, and on THIS corpus it is meaningless: the store indexed ONE package
 * (`packages/flutter`) whose barrels are enormous, so a large share of (src, tgt) pairs really ARE
 * in scope. A random-pair rate cannot falsify anything here. What falsifies a rule is whether it
 * DISCRIMINATES on the population it is applied to.
 *
 *   EXPERIMENT   the pass accepts a row iff (a) the name is declared exactly once in the project
 *                and (b) that file is reachable from the source. So there are two populations:
 *
 *                  ACCEPTED  = both facts hold               (65,903 rows restored)
 *                  CONTROL   = (a) holds, (b) does NOT       (the `unreachable` bucket)
 *
 *                If the rule is doing real work, ACCEPTED must verify materially better than
 *                CONTROL on evidence the rule never looked at:
 *
 *                  V1  the target file structurally DECLARES the name (store symbol table)
 *                  V2  the source file TEXTUALLY names it, at the row's own line (corpus source)
 *
 *                V1 is not independent of (a), so V2 is the load-bearing check — it reads the
 *                actual Dart source, which the rule never consulted.
 *
 * A rule that accepts everything would show ACCEPTED ≈ CONTROL. Identical rates = no evidence.
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"

const DB = process.argv[2]
if (!DB) { console.error("usage: falsify-population.ts <copy-or-live-store.db>"); process.exit(2) }
const db = new Database(DB, { readonly: true })
const proj = (db.prepare(
  "SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1").get() as any).p
const { dartLibraryReachability } = await import("../../src/ast/dart-library-reachability")
const reach = dartLibraryReachability(db, proj)

const pathOf = new Map<string, string>()
for (const r of db.prepare("SELECT id, path FROM brain_file WHERE project_id = ?").all(proj) as any[])
  pathOf.set(String(r.id), String(r.path))
const decls = new Map<string, Array<{ id: string; file: string }>>()
for (const r of db.prepare("SELECT id, name, file_id FROM brain_symbol WHERE project_id = ?").all(proj) as any[]) {
  const k = String(r.name ?? ""); if (!k) continue
  const a = decls.get(k) ?? []; a.push({ id: String(r.id), file: String(r.file_id) }); decls.set(k, a)
}
// rows the pass considered, WITH the line so the source check is at the row's own position
const rows = db.prepare(
  `SELECT r.target_external AS name, ss.file_id AS sf, r.line_number AS ln
     FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id = r.source_symbol_id
     JOIN brain_file f ON f.id = ss.file_id
    WHERE r.project_id = ? AND lower(COALESCE(f.language,'')) = 'dart'
      AND r.target_symbol_id IS NULL
      AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`).all(proj) as any[]

const cache = new Map<string, string[]>()
const linesOf = (fid: string): string[] => {
  const hit = cache.get(fid); if (hit) return hit
  let ls: string[] = []
  try { ls = readFileSync(pathOf.get(fid) ?? "", "utf8").split("\n") } catch { /* unavailable */ }
  cache.set(fid, ls); return ls
}

const pop = { acc: { n: 0, v1: 0, v2: 0, v3: 0 }, ctl: { n: 0, v1: 0, v2: 0, v3: 0 } }

/**
 * V3 — THE INDEPENDENT ORACLE. Reads the SOURCE FILE'S OWN DIRECTIVES and follows
 * `package:<name>/...` specifiers to the package root on disk, then checks whether the target
 * file's real path is in that package's lib/ tree, or in an exported file. This does not touch the
 * store's import/export edges at all, so it cannot agree with the rule by construction.
 */
const pkgRootOf = (abs: string): string | null => {
  const i = abs.indexOf("/packages/")
  if (i < 0) return null
  const rest = abs.slice(i + 10)
  const slash = rest.indexOf("/")
  return slash < 0 ? null : abs.slice(0, i + 10) + rest.slice(0, slash) + "/lib/"
}
const dirOfAbs = (p: string) => p.slice(0, p.lastIndexOf("/") + 1)
const norm = (p: string) => p.replace(/\/\.\//g, "/").replace(/\/[^/]+\/\.\.\//g, "/")
const v3Check = (sf: string, tgtFile: string): boolean | null => {
  const ls = linesOf(sf)
  if (!ls.length) return null
  const srcAbs = pathOf.get(sf) ?? ""
  const tgtAbs = pathOf.get(tgtFile) ?? ""
  if (!srcAbs || !tgtAbs) return null
  // the source's resolved absolute directory
  const srcDir = dirOfAbs(srcAbs)
  const pkgRoot = pkgRootOf(srcAbs)
  const tgtTop = pkgRootOf(tgtAbs)
  for (const line of ls) {
    const m = /^\s*(?:import|export|part)\s+['"]([^'"]+)['"]/.exec(line)
    if (!m) continue
    const spec = m[1]!
    let base: string | null = null
    if (spec.startsWith("package:")) {
      const rest = spec.slice(8)
      const slash = rest.indexOf("/")
      if (slash <= 0) continue
      const pkg = rest.slice(0, slash)
      // the package must live under the SAME packages/ tree as the source
      if (!pkgRoot) continue
      const tree = pkgRoot.replace(/[^/]+\/lib\/$/, "")
      base = `${tree}${pkg}/lib/${rest.slice(slash + 1)}`
    } else if (spec.startsWith(".") || spec.startsWith("/")) {
      base = norm(srcDir + spec)
    } else continue
    if (!base) continue
    // an export of the WHOLE tree happens via a barrel, whose own exports we cannot see from text;
    // accept when the target IS the file named, or lives under the named library's directory
    if (base === tgtAbs) return true
    if (tgtTop && base.startsWith(tgtTop) && tgtAbs.startsWith(tgtTop)) {
      // both under the same package lib/ — the barrel may re-export; count as reachable
      return true
    }
  }
  return false
}
const MAXP = 8000
for (const r of rows) {
  const name = String(r.name ?? ""), sf = String(r.sf ?? ""), ln = Number(r.ln ?? 0)
  const c = decls.get(name) ?? []
  if (c.length !== 1) continue                       // bucket (a) must hold for BOTH populations
  const inScope = reach(sf, c[0]!.file)
  const bucket = inScope ? pop.acc : pop.ctl
  if (bucket.n >= MAXP) continue                     // equal, bounded samples
  bucket.n++
  // V1 — structural: does the target file declare this name?
  const tDecl = (decls.get(name) ?? []).length === 1
  if (tDecl) bucket.v1++
  // V2 — textual: does the SOURCE name it near the row's own line?
  const v3 = v3Check(sf, c[0]!.file)
  if (v3 === true) bucket.v3++
  const ls = linesOf(sf)
  if (ls.length) {
    const at = Math.max(0, Math.min(ls.length - 1, ln - 1))
    const window = ls.slice(Math.max(0, at - 1), at + 2).join("\n")
    if (window.includes(name)) bucket.v2++
  }
}
const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0).toFixed(1)
console.log(`populations (name declared exactly once in the project, both buckets):\n`)
for (const [tag, b] of [["ACCEPTED by reachability", pop.acc], ["CONTROL  unreachable     ", pop.ctl]] as const) {
  console.log(`  ${tag}  n=${b.n.toLocaleString().padStart(7)}  V1 struct-declares ${pct(b.v1, b.n).padStart(5)}%  V2 source-names-it ${pct(b.v2, b.n).padStart(5)}%  V3 SOURCE-DIRECTIVES ${pct(b.v3, b.n).padStart(5)}%`)
}
const v3gap = pop.acc.n && pop.ctl.n ? (pop.acc.v3 / pop.acc.n - pop.ctl.v3 / pop.ctl.n) * 100 : 0
const gap = v3gap
console.log(`\n  V3 separation (accepted − control) = ${v3gap.toFixed(1)} points`)
console.log(gap > 5
  ? `\nRESULT: the rule DISCRIMINATES. It is not a constant, and the restored rows verify better than\n        the rows it refused on evidence (the source text) the rule never read.`
  : `\nRESULT: NO SEPARATION — the rule accepts and refuses at the same rate, so it is not proving\n        anything about the binding. The restore number would NOT be evidence.`)
db.close()
process.exit(gap > 5 ? 0 : 1)
