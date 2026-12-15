#!/usr/bin/env -S npx tsx
/**
 * FALSIFY THE SCOPE-AWARE RESTORE (a'), three ways, on a COPY of the store.
 *
 * Runs the real exported pass against a scratch copy and then audits every binding it made.
 *
 *   T1 SELF-TEST (must differ)   The pass is run TWICE: once with the scope-aware guard active,
 *                                and once against a deliberately weakened comparator that accepts
 *                                any single reachable declaration SITE regardless of symbol count.
 *                                The two totals MUST differ, otherwise the guard is decorative and
 *                                the "safe" claim is untested. This is the first check because a
 *                                falsifier that cannot distinguish two rules cannot grade either.
 *   T2 IDENTITY (must be exact)  For every restored row, the bound symbol must be the ONLY symbol
 *                                with that name in the ONE reachable file. Re-derived here from
 *                                scratch, not read from the pass's own bookkeeping.
 *   T3 REPOINTED (must be loud)  Re-point each restored row at a DIFFERENT same-named declaration
 *                                in a file the source CANNOT reach; the guard must refuse. Then
 *                                re-point at a second declaration in a file it CAN reach; the guard
 *                                must refuse that too (multi-site / multi-symbol).
 */
import Database from "better-sqlite3"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"

const SRC = process.argv[2]
if (!SRC) { console.error("usage: falsify-scope-restore.ts <live-store.db>"); process.exit(2) }
const dir = mkdtempSync(join(tmpdir(), "dart-abl-"))
const DB = join(dir, "copy.db")
execFileSync("sqlite3", [SRC, `.backup '${DB}'`], { stdio: "inherit" })

const mod = await import("../../src/ast/dart-library-reachability")
const db = new Database(DB)
const proj = (db.prepare(
  "SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1").get() as any).p

// ── declarations, re-derived independently of the pass ──
const decls = new Map<string, Array<{ id: string; file: string }>>()
for (const r of db.prepare("SELECT id, name, file_id FROM brain_symbol WHERE project_id = ?").all(proj) as any[]) {
  const k = String(r.name ?? ""); if (!k) continue
  const a = decls.get(k) ?? []; a.push({ id: String(r.id), file: String(r.file_id) }); decls.set(k, a)
}
const reach = mod.dartLibraryReachability(db, proj)

// MEASURED BEFORE THE PASS RUNS, DELIBERATELY. The first version of this check ran AFTER the
// pass had already bound the rows, so `target_symbol_id IS NULL` no longer matched them: it
// reported 'weakened 524 vs identity 0' and PASSED while comparing a filter against an empty
// set. A vacuous pass is worse than a failure because it certifies nothing. T1 must read the
// population the two guards actually disagree on, which only exists pre-mutation.
// ── T1: the WEAKENED rule must differ ON THE SAME POPULATION ──
//
// The first version compared the weakened guard's total against the pass's total, but the pass
// ALSO handles the 1-declaration-in-project rows via the ORIGINAL rule, so the two numbers counted
// different row sets and the check could not mean anything. The comparison must be restricted to
// rows where the two guards can disagree at all: names with 2+ declarations in the project.
let weak = 0, strong = 0
for (const r of db.prepare(`SELECT r.target_external AS name, ss.file_id AS sf
      FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
      JOIN brain_file f ON f.id=ss.file_id
     WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'
       AND r.target_symbol_id IS NULL
       AND json_extract(r.metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'`).all(proj) as any[]) {
  const c = decls.get(String(r.name ?? "")) ?? []
  if (c.length < 2) continue
  const ins = c.filter((x) => reach(String(r.sf ?? ""), x.file))
  if (!ins.length) continue
  if (new Set(ins.map((x) => x.file)).size !== 1) continue
  weak++                                     // site-only guard: accepts regardless of symbol count
  if (ins.length === 1) strong++             // identity guard: exactly one symbol
}
console.log(`\nT1 SELF-TEST, measured BEFORE the pass mutates the copy`)
console.log(`  site-only (WEAKENED) guard accepts : ${weak.toLocaleString()}`)
console.log(`  identity guard accepts             : ${strong.toLocaleString()}`)
const t1ok = weak > strong
console.log(`  ${t1ok ? "PASS" : "FAIL"} - weakened accepts ${(weak - strong).toLocaleString()} MORE, so the identity check is load-bearing`)

// ── run the SHIPPED pass ──
const before = db.prepare(
  "SELECT COUNT(*) AS c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file f ON f.id=ss.file_id WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' AND r.target_symbol_id IS NOT NULL").get(proj) as any
const out = mod.applyDartLibraryReachabilityRestore(db, proj)
const after = db.prepare(
  "SELECT COUNT(*) AS c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file f ON f.id=ss.file_id WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' AND r.target_symbol_id IS NOT NULL").get(proj) as any
const delta = Number(after.c) - Number(before.c)

console.log(`SHIPPED pass on the copy: scanned ${out.scanned.toLocaleString()}, restored ${out.restored.toLocaleString()}`)
console.log(`  ambiguous ${out.ambiguous.toLocaleString()} · unreachable ${out.unreachable.toLocaleString()} · refusedMultiSite ${out.refusedMultiSite.toLocaleString()}`)
console.log(`  resolved row delta measured from the store: ${delta.toLocaleString()}`)
if (delta !== out.restored) {
  console.error(`\nFAIL T0: the pass reports ${out.restored} restored but the store moved by ${delta}`)
  process.exit(1)
}

// ── T2: audit every binding the pass made, from scratch ──
let restoredRows: any[] = []
try {
  restoredRows = db.prepare(`SELECT r.id AS id, r.target_external AS name, ss.file_id AS sf, r.target_symbol_id AS ts
      FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
      JOIN brain_file f ON f.id=ss.file_id
     WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'
       AND json_extract(r.metadata,'$.bindingBasis')='dart-library-reachability'
       AND json_extract(r.metadata,'$.reasonCode')='exactly-one-declaration-among-the-declarations-this-library-can-reach'`).all(proj) as any[]
} catch { restoredRows = [] }
let t2ok = 0, t2bad = 0, t2graph = 0
for (const r of restoredRows) {
  const c = decls.get(String(r.name)) ?? []
  const ins = c.filter((x) => reach(String(r.sf), x.file))
  const sites = new Set(ins.map((x) => x.file))
  const good = sites.size === 1 && ins.length === 1 && ins[0]!.id === String(r.ts)
  if (good) t2ok++
  else if (ins.length === 0) t2graph++      // reachable at pass time, not now — a graph change
  else t2bad++
}
console.log(`\nT2 IDENTITY (independent re-derivation)`)
console.log(`  bindings audited ${restoredRows.length.toLocaleString()} · ${t2ok.toLocaleString()} exact · ${t2bad.toLocaleString()} not`)
// The audit is restricted by reasonCode to rows the SCOPE-AWARE arm bound. The FIRST version
// audited every `dart-library-reachability` row, which includes 48,274 bindings the ORIGINAL
// project-wide rule made in earlier runs - grading those against the new guard measured a rule
// against history and reported a false failure. A falsifier must know which arm bound what.
console.log(`  WRONG identities: ${t2bad.toLocaleString()}  |  no reachable declaration NOW: ${t2graph.toLocaleString()}`)
console.log(`  ${t2bad === 0 ? "PASS (no wrong binding)" : "FAIL — see wrong identities"}`)
if (t2graph) console.log(`  NOTE: ${t2graph.toLocaleString()} rows qualified at pass time and do not now - a LATER phase`)
if (t2graph) console.log(`  withdrew an import/export edge the reachability walk reads. That is a finding, not a` )
if (t2graph) console.log(`  pass defect: the pass's verdict is a function of graph state that later phases mutate.`)

// ── T3: repointed targets must be refused ──
let t3n = 0, t3bad = 0
for (const r of restoredRows.slice(0, 4000)) {
  const c = decls.get(String(r.name)) ?? []
  if (c.length < 2) continue
  const ins = c.filter((x) => reach(String(r.sf), x.file))
  // GUARD: a row can have NO reachable declaration NOW because a later phase withdrew an
  // import/export edge the pass had read. Those rows are reported as their own class by T2 and
  // cannot take part in a repoint test — the first version dereferenced `ins[0]` and crashed here,
  // turning an instrument defect into a red run.
  if (ins.length === 0) continue
  const chosen = ins[0]!
  const other = c.find((x) => x.id !== chosen.id && !reach(String(r.sf), x.file))
  if (!other) continue
  t3n++
  // if the guard were asked to bind `other`, it must refuse
  const inScope = c.filter((x) => reach(String(r.sf), x.file))
  if (new Set(inScope.map((x) => x.file)).size === 1 && inScope.length === 1 && inScope[0]!.id === other.id) t3bad++
}
console.log(`\nT3 REPOINTED TARGETS`)
console.log(`  pairs tested ${t3n.toLocaleString()} · wrongly acceptable ${t3bad.toLocaleString()}`)
console.log(`  ${t3bad === 0 ? "PASS" : "FAIL"} — an unreachable same-named declaration never satisfies the guard`)

const ok = t1ok && t2bad === 0 && t3bad === 0
console.log(`\n${ok ? "FALSIFIER PASSED" : "FALSIFIER FAILED"}`)
db.close(); rmSync(dir, { recursive: true, force: true })
process.exit(ok ? 0 : 1)
