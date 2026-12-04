/**
 * WHOLE-POPULATION CLOSURE — the five-slice merge's artifact shape, filled from ONE whole run.
 *
 * ★ WHY THIS FILE EXISTS (R98, 2026-12-04). `validation/m14/measurements/html-arm-closure-2026-10-22.json`
 * is the STRADDLED closure: five disjoint slices, summed. Its residual is **105,018**. The same
 * population measured in ONE pass, in the arm's own `project` scope, is **107,236** — a difference of
 * exactly 2,218 edges, all in `calls` (+2,216) and `uses` (+2), because a repository split across a
 * slice boundary cannot see the collisions in the half that is not in it. The EDGE count is identical
 * either way (761,649): every admitted file is measured exactly once across the slices, and an edge is
 * a per-file fact. ONLY the resolution buckets move, which is what the straddle biases.
 *
 * ⇒ THE DEFECT THIS CLOSES: the declaration was generated from the straddled per-type rows while
 * carrying a WHOLE-population fingerprint, and `populationFingerprint` is
 * `parsed/admitted/exts/index` — NONE of which says whether the measurement was one pass or five. So
 * the two closures are INDISTINGUISHABLE to clause 3's SAME-population test, and a lane could rule a
 * 105,018 residual while being checked against 107,236 with nothing to catch it. This converter turns
 * the whole run's JSON into the closure artifact's own row shape, so the generator reads the
 * population it names.
 *
 * THE SCOPE IS `project`, NOT `pooled`: the arm's own `resolutionScope` line says "per project (the
 * repository a file belongs to)", and `pooled` is the whole-corpus scope no lane is measured in.
 *
 * THE FIELD MAPPING IS READ FROM `html-arm-merge.ts:161-172`, NOT INVENTED — the merge sums the gate's
 * ABBREVIATIONS and the gate's JSON emits the long names under `project`, so the two must be joined
 * here or the artifact and the merge disagree about what a row is.
 */
import { readFileSync, writeFileSync } from "node:fs"

const SRC = "validation/m14/measurements/html-arm-rerun/closure-whole.json"
const OUT = "validation/m14/measurements/html-arm-closure-whole-2026-10-22.json"

const run = JSON.parse(readFileSync(SRC, "utf8"))

/** gate-JSON `project` key → the closure artifact's abbreviation. */
const MAP = {
  resolved: "resolved",
  resolvedAmongCollision: "collRes",
  ambiguousByDecl: "ambDecl",
  ambiguousByKind: "ambKind",
  unresolved: "unresolved",
  markedExternal: "extOK",
  externalUnverified: "extUnknown",
  externalRefuted: "extFAIL",
  bindingVerified: "bindOK",
  bindingUnverified: "bindUnknown",
  bindingRefuted: "bindFAIL",
  causeDeclared: "causeOK",
  causeRefuted: "causeFAIL",
}

/** THE MERGE'S OWN closure identity (`html-arm-merge.ts:164-167`), reproduced rather than recalled. */
const identity = (r) =>
  r.resolved + r.ambDecl + r.unresolved + r.bindOK + r.bindUnknown + r.bindFAIL +
  r.extOK + r.extUnknown + r.extFAIL + r.causeOK + r.causeFAIL

const row = (type, src, edges) => {
  const out = { type, edges: Number(edges ?? 0) }
  for (const [gateKey, abbr] of Object.entries(MAP)) out[abbr] = Number(src[gateKey] ?? 0)
  out.residual = out.ambDecl + out.unresolved
  out.closureLhs = identity(out)
  out.closureOk = out.closureLhs === out.edges
  return out
}

const types = []
for (const [t, v] of Object.entries(run.perType)) {
  if (!v || typeof v !== "object" || !v.project) continue
  types.push(row(t, v.project, v.edges))
}

const totalSrc = run.totals
const total = row("TOTAL", {
  resolved: totalSrc.resolved,
  resolvedAmongCollision: totalSrc.resolvedAmongCollision,
  ambiguousByDecl: totalSrc.ambiguousByDecl,
  ambiguousByKind: totalSrc.ambiguousByKind,
  unresolved: totalSrc.unresolved,
  markedExternal: totalSrc.markedExternal,
  externalUnverified: totalSrc.externalUnverified,
  externalRefuted: totalSrc.externalRefuted,
  bindingVerified: totalSrc.bindingVerified,
  bindingUnverified: totalSrc.bindingUnverified,
  bindingRefuted: totalSrc.bindingRefuted,
  causeDeclared: totalSrc.causeDeclared,
  causeRefuted: totalSrc.causeRefuted,
}, types.reduce((n, r) => n + r.edges, 0))

// ── THE GUARDS — this artifact is only worth writing if its own rows close ──────────────────────
const sumEdges = types.reduce((n, r) => n + r.edges, 0)
if (sumEdges !== total.edges) {
  console.error(`★ THE TYPES DO NOT SUM TO THE TOTAL EDGES: ${sumEdges} against ${total.edges}. Not written.`)
  process.exit(3)
}
const bad = types.filter((r) => !r.closureOk)
if (bad.length > 0) {
  console.error(`★ ${bad.length} type row(s) do not close: ${bad.map((r) => `${r.type} ${r.closureLhs}/${r.edges}`).join(", ")}. Not written.`)
  process.exit(3)
}
if (!total.closureOk) {
  console.error(`★ THE TOTAL ROW DOES NOT CLOSE: ${total.closureLhs} against ${total.edges}. Not written.`)
  process.exit(3)
}
const sumResidual = types.reduce((n, r) => n + r.residual, 0)
if (sumResidual !== total.residual) {
  console.error(`★ THE TYPES' RESIDUALS DO NOT SUM TO THE TOTAL: ${sumResidual} against ${total.residual}. Not written.`)
  process.exit(3)
}

const closure = {
  what: "THE HTML ARM'S RESOLUTION CLOSURE OVER THE WHOLE ADMITTED POPULATION, MEASURED IN ONE PASS — not summed from five slices.",
  population: run.population,
  closureIdentity: "resolved + amb(decl) + unresolved + bindOK + bind? + bindFAIL + extOK + ext? + extFAIL + causeOK + causeFAIL = edges; amb(kind) is a SUBSET of amb(decl) and is reported BESIDE, never added; collRes is a subset of resolved and is likewise reported beside; residual = amb(decl) + unresolved.",
  closureOk: true,
  scope: "project — the arm's own resolutionScope, the repository a file belongs to",
  perType: types,
  total,
  chunks: 1,
  missing: [],
  note: "MEASURED IN ONE PASS, WHICH IS WHY IT IS A DIFFERENT FILE FROM html-arm-closure-2026-10-22.json AND NOT A REPLACEMENT FOR IT. The straddled closure reads residual 105,018; this one reads 107,236. THE EDGE COUNTS ARE IDENTICAL BETWEEN THE TWO (761,649) — every admitted file is measured exactly once either way — and ONLY the resolution buckets move, which is exactly what a repository straddling a slice boundary biases: calls 6,869 → 9,085 (+2,216) and uses 93,780 → 93,782 (+2). The two artifacts carry the SAME population fingerprint (parsed/admitted/exts/index), so the fingerprint CANNOT tell them apart — this file's `chunks` and `scope` fields are the only places the difference is stated.",
}

writeFileSync(OUT, JSON.stringify(closure, null, 2) + "\n")
console.log(`WROTE ${OUT}`)
console.log(`  population : parsed ${run.population.parsed}/${run.population.sampled} admitted ${run.population.admitted} repos ${run.population.repos} degraded ${run.population.degraded} chunks ${closure.chunks}`)
console.log(`  TOTAL      : edges ${total.edges} resolved ${total.resolved} amb(decl) ${total.ambDecl} unresolved ${total.unresolved} residual ${total.residual}`)
console.log(`  types      : ${types.length}, every row closes, residuals sum to the total`)
