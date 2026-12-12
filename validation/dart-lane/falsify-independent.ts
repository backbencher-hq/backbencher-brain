#!/usr/bin/env -S npx tsx
/**
 * THE INDEPENDENT FALSIFIER — a second implementation of "can this file see that declaration",
 * built from the DART SOURCE TEXT ALONE, used to grade the store-graph rule.
 *
 * Why a second implementation is required: the restore pass proves reachability from the store's
 * `imports`/`exports` edges. Grading that proof against those same edges is circular. This file
 * therefore resolves reachability the way the Dart compiler does, from the directives written in
 * the files on disk:
 *
 *     reach'(src) = closure over  { import 'x' } ∪ { export 'y' }  starting at `src`
 *     specifier  ->  absolute path:
 *         package:<p>/<rest>  ->  <tree>/<p>/lib/<rest>
 *         relative            ->  dirname(src) + spec   (with ./ and ../ resolved)
 *
 * It reads NO relationship rows and NO brain_import rows. Its only inputs are `brain_file.path`
 * (to find the files) and the corpus on disk. Two implementations that disagree are a finding;
 * two that agree on a population the store-graph rule SPLIT is the evidence.
 *
 * Reports ACCEPTED vs CONTROL (the rows the rule refused) on the V3 oracle, and requires a real
 * separation. A rule that accepts everything would show the same rate in both buckets.
 */
import Database from "better-sqlite3"
import { readFileSync, existsSync } from "node:fs"
import { dirname, resolve } from "node:path"

const DB = process.argv[2]
if (!DB) { console.error("usage: falsify-independent.ts <copy-or-live-store.db>"); process.exit(2) }
const db = new Database(DB, { readonly: true })
const proj = (db.prepare(
  "SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1").get() as any).p

const pathOf = new Map<string, string>()
for (const r of db.prepare("SELECT id, path FROM brain_file WHERE project_id = ?").all(proj) as any[])
  pathOf.set(String(r.id), String(r.path))

const textCache = new Map<string, string[]>()
const linesOf = (abs: string): string[] => {
  const hit = textCache.get(abs); if (hit) return hit
  let ls: string[] = []
  try { ls = readFileSync(abs, "utf8").split("\n") } catch { /* not on disk */ }
  textCache.set(abs, ls); return ls
}

const DIR_RE = /^\s*(?:import|export)\s+['"]([^'"]+)['"]/gm
const PART_RE = /^\s*part\s+['"]([^'"]+)['"]/gm
const parseSpecs = (abs: string): string[] => {
  const t = linesOf(abs).join("\n")
  const out: string[] = []
  for (const re of [DIR_RE, PART_RE])
    for (const m of t.matchAll(re)) if (m[1]) out.push(m[1])
  return out
}

/** `package:<p>/<rest>` -> the package lib root, derived from the SOURCE file's own location. */
const packageTree = (abs: string): string | null => {
  const i = abs.lastIndexOf("/packages/")
  if (i < 0) return null
  return abs.slice(0, i + 10) // ".../packages/"
}
const resolveSpec = (fromAbs: string, spec: string): string | null => {
  if (spec.startsWith("package:")) {
    const tree = packageTree(fromAbs)
    if (!tree) return null
    const rest = spec.slice(8)
    const slash = rest.indexOf("/")
    if (slash <= 0) return null
    return `${tree}${rest.slice(0, slash)}/lib/${rest.slice(slash + 1)}`
  }
  if (spec.startsWith("dart:") || spec.startsWith("http")) return null
  // A BARE RELATIVE URI IS LEGAL DART and this oracle skipped all of them at first.
  // `export 'src/foundation/annotations.dart'` has no `./` prefix: the Dart spec resolves any
  // specifier that is not a URI scheme against the importing file's own directory. Requiring a
  // leading `.` cost 3,413 directive lines in `flutter/lib` alone, so every barrel looked empty,
  // its closure collapsed to the handful of direct imports, and the oracle scored 0.2%/0.0% —
  // indistinguishable from "the rule does not discriminate". The oracle was broken, not the rule.
  if (/^[a-zA-Z0-9_./-]+\.dart$/.test(spec)) return resolve(dirname(fromAbs), spec)
  if (spec.startsWith(".") || spec.startsWith("/")) return resolve(dirname(fromAbs), spec)
  return null
}

const reachCache = new Map<string, Set<string>>()
/** The file set `src` can see, by walking directives on disk. Memoised per source file. */
const reachPrime = (srcAbs: string): Set<string> => {
  const hit = reachCache.get(srcAbs); if (hit) return hit
  const seen = new Set<string>()
  const queue: string[] = []
  for (const spec of parseSpecs(srcAbs)) {
    const p = resolveSpec(srcAbs, spec)
    if (p) queue.push(p)
  }
  while (queue.length) {
    const cur = queue.pop()!
    if (seen.has(cur) || !existsSync(cur)) continue
    seen.add(cur)
    // follow that file's OWN exports (and parts) transitively — a barrel's membership
    const t = linesOf(cur).join("\n")
    for (const m of t.matchAll(/^\s*(?:export|part)\s+['"]([^'"]+)['"]/gm)) {
      const p = resolveSpec(cur, m[1]!)
      if (p && !seen.has(p)) queue.push(p)
    }
  }
  reachCache.set(srcAbs, seen); return seen
}

const decls = new Map<string, Array<{ file: string }>>()
for (const r of db.prepare("SELECT name, file_id FROM brain_symbol WHERE project_id = ?").all(proj) as any[]) {
  const k = String(r.name ?? ""); if (!k) continue
  const a = decls.get(k) ?? []; a.push({ file: String(r.file_id) }); decls.set(k, a)
}
const rows = db.prepare(
  `SELECT r.target_external AS name, ss.file_id AS sf
     FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id = r.source_symbol_id
     JOIN brain_file f ON f.id = ss.file_id
    WHERE r.project_id = ? AND lower(COALESCE(f.language,'')) = 'dart'
      AND r.target_symbol_id IS NULL
      AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`).all(proj) as any[]

const { dartLibraryReachability } = await import("../../src/ast/dart-library-reachability")
const storeReach = dartLibraryReachability(db, proj)

const b = { acc: { n: 0, ok: 0 }, ctl: { n: 0, ok: 0 }, agree: 0, disagree: 0 }
const MAXP = 4000
for (const r of rows) {
  const name = String(r.name ?? ""), sf = String(r.sf ?? "")
  const c = decls.get(name) ?? []
  if (c.length !== 1) continue
  const sfAbs = pathOf.get(sf) ?? "", tgtAbs = pathOf.get(c[0]!.file) ?? ""
  if (!sfAbs || !tgtAbs) continue
  const storeSays = storeReach(sf, c[0]!.file)
  const primeSays = reachPrime(sfAbs).has(tgtAbs)
  if (storeSays === primeSays) b.agree++; else b.disagree++
  const bucket = storeSays ? b.acc : b.ctl
  if (bucket.n >= MAXP) continue
  bucket.n++
  if (primeSays) bucket.ok++
}
const pct = (a: number, n: number) => (n ? (a / n) * 100 : 0).toFixed(1)
console.log("INDEPENDENT ORACLE (source-text directive walk, no relationship rows read)\n")
console.log(`  ACCEPTED by store-graph rule   n=${b.acc.n.toLocaleString().padStart(6)}  reach'=true ${pct(b.acc.ok, b.acc.n).padStart(5)}%`)
console.log(`  CONTROL  refused by rule       n=${b.ctl.n.toLocaleString().padStart(6)}  reach'=true ${pct(b.ctl.ok, b.ctl.n).padStart(5)}%`)
const sep = b.acc.n && b.ctl.n ? (b.acc.ok / b.acc.n - b.ctl.ok / b.ctl.n) * 100 : 0
console.log(`\n  SEPARATION = ${sep.toFixed(1)} points`)
console.log(`  two implementations agree on ${(b.agree / (b.agree + b.disagree) * 100).toFixed(1)}% of ${(b.agree + b.disagree).toLocaleString()} rows`)
console.log(sep > 40
  ? `\nVERDICT: the rule DISCRIMINATES against an oracle it shares no code or data with.`
  : `\nVERDICT: NO SEPARATION — the restore number would not be evidence.`)
db.close()
process.exit(sep > 40 ? 0 : 1)
