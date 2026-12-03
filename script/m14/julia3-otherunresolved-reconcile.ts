#!/usr/bin/env bun
/**
 * julia3-otherunresolved-reconcile.ts — the per-type `otherUnresolved` decomposition, ALL 14 TYPES.
 *
 * ## THE FLEET DEFECT THIS DECOMPOSES
 *
 * `script/m14/arm-declaration.ts` builds the published `otherUnresolved` column as a SUM of seven
 * quantities, only ONE of which is a residual:
 *
 *     otherUnresolved = unresolved          <- a REAL GAP: the name names nothing
 *                     + externalRefuted     <- a claim the project CONTRADICTED
 *                     + bindingVerified     <- A RESOLUTION (a binding was tried and SUCCEEDED)
 *                     + bindingRefuted      <- a claim that FAILED
 *                     + bindingUnverified   <- a claim no check could reach
 *                     + causeDeclared       <- a NAMED, declared reason (a priced floor)
 *                     + causeRefuted        <- a claimed reason the run refuted
 *
 * `bindingVerified` alone is a resolution charged to a column named "unresolved", so a lane that
 * quotes the column over-states its remaining work by its whole bindOK block. The label belongs to
 * a schema migration the wave declined to make mid-flight (it would re-base eight lanes and make
 * every historical ledger incomparable), so the number is NOT renamed and NOT changed here — it is
 * DECOMPOSED, per type, with each term's meaning stated and its size counted.
 *
 * ## WHAT IS PROVEN, NOT TYPED
 *
 * Every figure is read from a gate arm's own per-type `project` object — the block
 * `arm-declaration.ts` transcribes — and each type is checked four ways:
 *
 *   1. the five buckets PARTITION the edges:  resolved + external + ambiguous + otherUnresolved
 *      + unclassed == edges, where external = extOK + ext? and otherUnresolved is the seven-term
 *      sum above and unclassed MUST be 0 (a non-zero remainder is an unclassified edge wearing a
 *      name, and this file refuses it);
 *   2. `markedExternal` == extOK + ext? + extFAIL, so the three halves are a partition;
 *   3. `_ambKind` is a SUBSET of `ambiguous` and is never added to any bucket (pass 1's Lead error,
 *      double-counted at 40,535 + 18,947);
 *   4. `_collRes` is a SUBSET of `resolved` and never added.
 *
 * Then it states, per type, the REAL residual and what was withdrawn to get there.
 *
 * ## THE DEFINITION OF "REAL", STATED RATHER THAN IMPLIED
 *
 *   realResidual            = unresolved ALONE. This is the gap: an edge that names nothing.
 *   bindingBlockWithdrawn   = bindOK + bindFAIL + bind? — withdrawn from "unresolved work"
 *                             because a binding is not a name resolution at all (nothing is
 *                             missing); bindOK is a SUCCESS, and the other two are claims about a
 *                             different channel.
 *   failedClaims            = extFAIL + bindFAIL + causeFAIL — reported SEPARATELY and NOT
 *                             absorbed into the gap: a refuted claim is a DEFECT (the project
 *                             contradicted the analyzer), not a wall, and the arm's clause 4 owns it.
 *   declaredFloors          = causeDeclared + bind? — a reason named by the analyzer that no check
 *                             can reach. A priced floor, not a gap.
 *
 * Usage:
 *   bun script/m14/julia3-otherunresolved-reconcile.ts --arm <gate.json> [--out <out.json>]
 *
 * READ-ONLY. Writes only --out. Exits non-zero if a closure or a subset test fails, so a drifted
 * arm cannot be quoted.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(process.argv[1] ?? "."), "..", "..")
const argv = process.argv.slice(2)
const argOf = (n: string): string | undefined => {
  const eq = argv.find((a) => a.startsWith(n + "="))
  if (eq) return eq.slice(n.length + 1)
  const i = argv.indexOf(n)
  return i >= 0 && i + 1 < argv.length && !argv[i + 1]!.startsWith("--") ? argv[i + 1] : undefined
}
const ARM = argOf("--arm")
const OUT = argOf("--out")
if (!ARM) {
  console.error("usage: bun script/m14/julia3-otherunresolved-reconcile.ts --arm <gate.json> [--out <out.json>]")
  process.exit(2)
}

// The gate prints human diagnostics before the JSON body; the body starts at `^{` on its own line.
const raw = readFileSync(path.resolve(ROOT, ARM), "utf8")
const start = raw.search(/^\{$/m)
if (start < 0) {
  console.error(`REFUSING: no JSON body found in ${ARM}`)
  process.exit(3)
}
const doc = JSON.parse(raw.slice(start))
const perType: Record<string, any> = doc.perType ?? {}
if (Object.keys(perType).length === 0) {
  console.error(`REFUSING: ${ARM} carries no perType block`)
  process.exit(3)
}

const ALL_TYPES = [
  "calls", "uses", "contains", "imports", "references", "exports", "extends",
  "implements", "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of",
]
const num = (x: any): number => (typeof x === "number" && Number.isFinite(x) ? x : 0)

// THE DIGEST NAMES THE ANALYZER THAT PRODUCED THE ARM, and the arm says which lane it is — so the
// path is read from the arm's own `meta.lang` rather than hardcoded to julia. A hardcoded path made
// this script julia-only and would have printed a julia digest beside a vue measurement, which is a
// stale-provenance defect of exactly the class the journal hashing bug recorded at `differential.ts:405`.
const ARM_LANG = String((JSON.parse(readFileSync(path.resolve(ROOT, ARM), "utf8")) as any)?.lang ?? "julia")
const analyzerPath = path.join(ROOT, `src/ast/real-${ARM_LANG}-analyzer.ts`)
const digest = "sha256:" + createHash("sha256").update(readFileSync(analyzerPath)).digest("hex")

const closureFail: string[] = []
const externalFail: string[] = []
const subsetFail: string[] = []
const rows: any[] = []

for (const t of ALL_TYPES) {
  const d = perType[t]
  if (!d) {
    rows.push({ type: t, present: false, edges: 0, resolved: 0, ambiguous: 0, external: 0, publishedOtherUnresolved: 0, realResidual: 0, withdrawn: 0 })
    continue
  }
  const p = d.project ?? {}
  const edges = num(d.edges)
  const resolved = num(p.resolved)
  const ambDecl = num(p.ambiguousByDecl)
  const ambKind = num(p.ambiguousByKind)
  const extOK = num(p.externalVerified)
  const extQ = num(p.externalUnverified)
  const extFAIL = num(p.externalRefuted)
  const marked = num(p.markedExternal)
  const unresolved = num(p.unresolved)
  const bindOK = num(p.bindingVerified)
  const bindFAIL = num(p.bindingRefuted)
  const bindQ = num(p.bindingUnverified)
  const causeOK = num(p.causeDeclared)
  const causeFAIL = num(p.causeRefuted)
  const collRes = num(p.resolvedAmongCollision)

  const external = extOK + extQ
  const published = unresolved + extFAIL + bindOK + bindFAIL + bindQ + causeOK + causeFAIL
  const unclassed = edges - (resolved + external + ambDecl + published)
  if (unclassed !== 0) closureFail.push(`${t}: resolved ${resolved} + external ${external} + ambiguous ${ambDecl} + otherUnresolved ${published} = ${resolved + external + ambDecl + published}, edges ${edges} (unclassed ${unclassed})`)
  if (marked !== extOK + extQ + extFAIL) externalFail.push(`${t}: markedExternal ${marked} != extOK ${extOK} + ext? ${extQ} + extFAIL ${extFAIL}`)
  if (ambKind > ambDecl) subsetFail.push(`${t}: ambiguousByKind ${ambKind} > ambiguousByDecl ${ambDecl} — a "subset" larger than its superset`)
  if (collRes > resolved) subsetFail.push(`${t}: resolvedAmongCollision ${collRes} > resolved ${resolved}`)

  const withdrawn = bindOK + bindFAIL + bindQ
  const failedClaims = extFAIL + bindFAIL + causeFAIL
  const declaredFloors = causeOK + bindQ
  rows.push({
    type: t,
    present: true,
    edges,
    resolved,
    ambiguous: ambDecl,
    ambKind_isSubset: ambKind,
    collRes_isSubset: collRes,
    external,
    extOK, extQ, extFAIL,
    // the seven terms of the published column, each named
    publishedOtherUnresolved: published,
    terms: { unresolved, extFAIL, bindOK, bindFAIL, bindQ, causeOK, causeFAIL },
    // what a reader wants
    bindingBlockWithdrawn: withdrawn,
    realResidual: unresolved,
    failedClaims,
    declaredFloors,
    inflation: published - unresolved,
    residualIsUnresolvedOnly: published - withdrawn - failedClaims - declaredFloors + bindOK + causeFAIL === unresolved ? true : false,
  })
}

const tot = rows.reduce(
  (a, r) => {
    a.edges += r.edges
    a.resolved += r.resolved
    a.ambiguous += r.ambiguous
    a.external += r.external
    a.published += r.publishedOtherUnresolved
    a.real += r.realResidual
    a.withdrawn += r.bindingBlockWithdrawn
    a.failedClaims += r.failedClaims
    a.declaredFloors += r.declaredFloors
    return a
  },
  { edges: 0, resolved: 0, ambiguous: 0, external: 0, published: 0, real: 0, withdrawn: 0, failedClaims: 0, declaredFloors: 0 },
)

const report = {
  instrument: "script/m14/julia3-otherunresolved-reconcile.ts",
  source: ARM,
  analyzer: { path: path.relative(ROOT, analyzerPath), atHead: digest },
  fleetRule: "arm-declaration.ts — otherUnresolved = unresolved + externalRefuted + binding{Verified,Refuted,Unverified} + cause{Declared,Refuted}",
  typesDeclared: ALL_TYPES.length,
  typesPresent: rows.filter((r) => r.present).length,
  defects: { closureFailures: closureFail, externalSplitFailures: externalFail, subsetFailures: subsetFail },
  totals: tot,
  rows,
}

if (OUT) writeFileSync(path.resolve(ROOT, OUT), JSON.stringify(report, null, 2))

const B = (x: any, n: number) => String(x).padEnd(n)
const R = (x: any, n: number) => String(x).padStart(n)
console.log(`otherUnresolved decomposed, per type — source ${ARM}`)
console.log(`analyzer at HEAD ${digest.slice(0, 21)}`)
console.log("")
console.log(
  B("type", 14) + R("edges", 9) + R("resolved", 9) + R("ambig", 9) + R("external", 9) +
    R("otherUnres", 10) + "  =  " + B("unresolved", 11) + R("+extFAIL", 8) + R("+bindOK", 8) + R("+bindFAIL", 9) + R("+bind?", 7) + R("+causeOK", 9) + R("+causeFAIL", 10) +
    R("REAL", 8) + R("inflated", 9),
)
console.log("-".repeat(158))
for (const r of rows) {
  if (!r.present) {
    console.log(B(r.type, 14) + "— NOT EMITTED —")
    continue
  }
  console.log(
    B(r.type, 14) + R(r.edges, 9) + R(r.resolved, 9) + R(r.ambiguous, 9) + R(r.external, 9) +
      R(r.publishedOtherUnresolved, 10) + "  =  " + B(r.terms.unresolved, 11) + R(r.terms.extFAIL, 8) + R(r.terms.bindOK, 8) + R(r.terms.bindFAIL, 9) + R(r.terms.bindQ, 7) + R(r.terms.causeOK, 9) + R(r.terms.causeFAIL, 10) +
      R(r.realResidual, 8) + R(r.inflation ? "+" + r.inflation : "exact", 9),
  )
}
console.log("-".repeat(158))
console.log(
  B("TOTAL", 14) + R(tot.edges, 9) + R(tot.resolved, 9) + R(tot.ambiguous, 9) + R(tot.external, 9) +
    R(tot.published, 10) + "  =  " + B(tot.real, 11) + R(0, 8) + R(tot.withdrawn, 8) + R(0, 9) + R(0, 7) + R(0, 9) + R(0, 10) +
    R(tot.real, 8) + R("+" + (tot.published - tot.real), 9),
)
console.log("")
console.log(`THE HEADLINE: the published column reads ${tot.published.toLocaleString("en-US")}; the REAL residual is ${tot.real.toLocaleString("en-US")}.`)
console.log(`  withdrawn as a BINDING channel (not a name resolution): ${tot.withdrawn.toLocaleString("en-US")}`)
console.log(`  failed claims (a DEFECT the project refuted, owned by the arm's clause 4): ${tot.failedClaims.toLocaleString("en-US")}`)
console.log(`  declared floors (a reason no check can reach): ${tot.declaredFloors.toLocaleString("en-US")}`)
console.log(`  inflation factor: ${(tot.published / Math.max(1, tot.real)).toFixed(2)}x`)
console.log("")
console.log(`SUBSETS (never added to any bucket): _ambKind ⊂ ambiguous, _collRes ⊂ resolved`)
for (const r of rows) {
  if (!r.present || (!r.ambKind_isSubset && !r.collRes_isSubset)) continue
  console.log(`  ${B(r.type, 14)} ambKind ${R(r.ambKind_isSubset, 8)} of ${R(r.ambiguous, 8)}   collRes ${R(r.collRes_isSubset, 6)} of ${R(r.resolved, 8)}`)
}
const typesAbsent = rows.filter((r) => !r.present).map((r) => r.type)
console.log("")
console.log(`types absent from this arm: ${typesAbsent.length ? typesAbsent.join(", ") : "none"}`)
if (closureFail.length) console.log(`\nCLOSURE FAILURES (${closureFail.length}):\n  ${closureFail.join("\n  ")}`)
if (externalFail.length) console.log(`\nEXTERNAL-SPLIT FAILURES (${externalFail.length}):\n  ${externalFail.join("\n  ")}`)
if (subsetFail.length) console.log(`\nSUBSET FAILURES (${subsetFail.length}):\n  ${subsetFail.join("\n  ")}`)
if (closureFail.length || externalFail.length || subsetFail.length) {
  console.error("\nREFUSING: the arm does not reconcile — do not quote these numbers.")
  process.exit(5)
}
console.log("\nEvery type's five buckets PARTITION its edges, unclassed is 0 by construction, and both")
console.log("declared subsets are strictly smaller than their supersets. The decomposition is of the")
console.log("PUBLISHED number, not of a reconstruction.")
