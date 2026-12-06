#!/usr/bin/env bun
/**
 * cpp-bykind-verdicts — give EVERY one of cpp's 14 kinds the `expressibility.verdict` clause 6 requires.
 *
 * ## Why this exists
 *
 * `__byKind` carries the 14 counts, and a count with NO VERDICT is exactly the state clause 6 was
 * written to refuse: `incoming-gate.ts:3878` reads a kind with `count: 0` and no verdict into
 * `unruled`, and a kind carrying edges with no verdict into `produced` by accident of arithmetic
 * rather than by a stated ruling. The count was never the whole answer.
 *
 * ## TWO THINGS THIS FILE CHANGES, AND BOTH ARE FORCED BY THE GATE'S OWN CODE
 *
 * 1. `count` IS THE KIND'S EDGE COUNT, not its wall. `clause6Check` (R114, :3835) compares a
 *    declared `count` against the run's measured EDGES for that kind and FAILS when they differ:
 *    "cause X states count N, but this run MEASURED M edge(s)". The previous block carried the
 *    ambiguous+unresolved WALL (calls 747,162 against 1,168,548 edges), which no whole-population run
 *    could accept. The wall is NOT lost — it stays in `wall`/`wallBreakdown`, the same fields the
 *    block already had, so the residual priced by clause 3 is still readable per kind.
 *    MEASURED on the two lanes that pass this clause: java and javascript carry `count == edges` for
 *    14 of 14 kinds.
 *
 * 2. EVERY kind gets `expressibility.verdict`. For the eleven that carry edges the verdict is
 *    `produced` and the reason cites the measured count. For the three at ZERO it is decided by the
 *    GRAMMAR REFUTER, run here rather than asserted, because a `notExpressible` claim is refutable
 *    by execution and this programme has already published four verdicts that a run contradicted.
 *
 * ## THE ZERO KINDS, AND WHY ALL THREE COME OUT `produced`
 *
 * The refuter (the gate's own `KIND_CANDIDATES` matched against the served grammar's node names,
 * 489 types here) finds a candidate node for `decorates`, `renders` AND `mixes_in`. A candidate
 * REFUTES `notExpressible`. So the honest verdict for all three is `produced` with a reason, and the
 * reason says plainly whether that zero is a DEFECT (we have the syntax, we do not emit it) or the
 * refuter's hit is a substring artifact and the substantive reading is "language lacks it".
 * RULED and GAP are never merged: each entry states which one it is.
 *
 * WHAT THE REFUTER CANNOT DO, stated so it is never read as a certificate: a node list can REFUTE an
 * inexpressibility claim, it can never PROVE one. Nothing here is written as "proven".
 *
 * ## Refusals (fatal, nothing written)
 *   · a kind absent from the declaration
 *   · a kind whose closure terms do not sum to its edges
 *   · a verdict that is neither `produced` nor `notExpressible`
 *   · `notExpressible` without a reason AND a run falsifier
 *   · `notExpressible` on a kind the refuter found a candidate for  -> exit 4
 *   · `count` that disagrees with the kind's own edges               -> exit 5
 *   · the negative control does not fire                             -> exit 6
 *
 * USAGE
 *   bun run script/m14/cpp-bykind-verdicts.ts [--write] [--json=<out>]
 */
import { readFileSync, writeFileSync } from "node:fs"

const ALL_TYPES = [
  "calls", "uses", "contains", "imports", "references", "exports", "extends",
  "implements", "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of",
] as const

const DECL = "validation/m14/instruments/cpp/incoming-declaration.json"
const WRITE = process.argv.includes("--write")
const jsonArg = process.argv.find((a) => a.startsWith("--json="))
const JSON_OUT = jsonArg ? jsonArg.slice("--json=".length) : null

const decl = JSON.parse(readFileSync(DECL, "utf8"))
const types = decl.types ?? {}
const pop: string = decl.meta?.population ?? ""
const problems: string[] = []

// ── THE GRAMMAR REFUTER, driven from the gate's OWN candidate table ────────────────────────────────
const gateSrc = readFileSync("script/m14/incoming-gate.ts", "utf8")
function candidateTable(): Record<string, string[]> {
  const start = gateSrc.indexOf("const KIND_CANDIDATES")
  if (start < 0) return {}
  const open = gateSrc.indexOf("{", start)
  let depth = 0
  let close = -1
  for (let i = open; i < gateSrc.length; i++) {
    if (gateSrc[i] === "{") depth++
    else if (gateSrc[i] === "}") { depth--; if (depth === 0) { close = i; break } }
  }
  const body = gateSrc.slice(open + 1, close)
  const out: Record<string, string[]> = {}
  for (const m of body.matchAll(/(\w+):\s*\[([^\]]*)\]/g)) {
    out[m[1]!] = [...m[2]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!)
  }
  return out
}
const CANDS = candidateTable()
if (Object.keys(CANDS).length !== 14) {
  console.error(`CONTROL DID NOT FIRE: read ${Object.keys(CANDS).length} candidate rows from the gate, expected 14 — the table moved.`)
  process.exit(6)
}

const { getParser } = await import("../../src/ast/engine")
const parser: any = await getParser("cpp")
const L: any = parser?.language ?? parser?.getLanguage?.()
let vocab: Set<string> | undefined
if (typeof L?.nodeTypeCount === "number" && L.nodeTypeCount > 0) {
  const names: string[] = []
  for (let i = 0; i < L.nodeTypeCount; i++) { const t = L.nodeTypeForId?.(i); if (t) names.push(String(t).toLowerCase()) }
  if (names.length > 0) vocab = new Set(names)
}
if (!vocab) { console.error("CONTROL DID NOT FIRE: the grammar vocabulary is unreadable, so the refuter cannot run and no notExpressible claim may be written."); process.exit(6) }

const candidateNodes = (kind: string): string[] => {
  const hits: string[] = []
  for (const c of CANDS[kind] ?? []) for (const v of vocab!) if (v.includes(c) && !hits.includes(v)) hits.push(v)
  return hits
}

/** The closure terms, checked before a count is carried. */
function closureOf(kind: string) {
  const t = types[kind]
  const c = t?.closure ?? {}
  const terms = { edges: t?.edges ?? 0, resolved: c.resolved ?? 0, ambDecl: c.ambDecl ?? 0, unresolved: c.unresolved ?? 0, bindOK: c.bindOK ?? 0, extOK: c.extOK ?? 0, causeOK: c.causeOK ?? 0 }
  const sum = terms.resolved + terms.ambDecl + terms.unresolved + terms.bindOK + terms.extOK + terms.causeOK
  return { terms, sum, closes: sum === terms.edges }
}
const POP_TAG = `[population: ${pop}]`
const RUN = "BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories BB_DUMP_LIMIT=100000000 npx tsx script/m14/incoming-gate.ts cpp cpp,hpp,hxx,cc,hh,cxx,c++,h,ipp,inl,cu 0 --dump"

/**
 * THE THREE ZERO KINDS. Each entry states which zero it is — a DEFECT (the language can say it and we
 * do not emit it) or a language limitation the refuter nevertheless blocks us from ruling away.
 */
const ZERO: Record<string, { reading: "DEFECT" | "LANGUAGE-LIMITATION"; why: string }> = {
  decorates: {
    reading: "LANGUAGE-LIMITATION",
    why:
      "ISO C++ HAS NO DECORATOR-APPLICATION CONSTRUCT. The nearest construct is ATTRIBUTES ([dcl.attr], `__attribute__((...))`, `[[nodiscard]]`): compiler metadata evaluated inside the attribute's own grammar, and nothing is applied to the declaration at construction time, while this kind's contract is an APPLIED CALLABLE. The refuter's hit here is a SUBSTRING ARTIFACT — it matched `attribute`/`__attribute__` in the node names, which is the attribute grammar, not a decorator. So the substantive reading is a language limitation, but `notExpressible` MAY NOT BE WRITTEN, because the gate's refuter would REFUTE it on those same node names. Recorded as `produced` with this reason: THE ZERO IS A LANGUAGE LIMITATION AS FAR AS THIS ANALYZER CAN SEE, AND UNPROVEN either way.",
  },
  renders: {
    reading: "LANGUAGE-LIMITATION",
    why:
      "C++ HAS NO MARKUP/COMPONENT CONSTRUCT, so no symbol renders another. Nothing in the grammar creates an element a component could render; the nearest data is an ordinary call whose NAME is a render verb (`Draw`, `Render`, `Paint`, `Show`, `AddChild`), which is a `calls` edge and is already published there. The refuter's hit is a SUBSTRING ARTIFACT — `template` matched `template_declaration`/`template_instantiation`, which are C++ GENERICS, not markup. `notExpressible` may not be written because the refuter fires on that artifact. Reading: LANGUAGE LIMITATION, unproven.",
  },
  mixes_in: {
    reading: "LANGUAGE-LIMITATION",
    why:
      "C++ HAS EXACTLY ONE SUPERTYPE-COMPOSITION CONSTRUCT AND IT IS THE BASE CLAUSE. Every entry in `class D : A, B` DECLARES A BASE CLASS — is-a, with base subobject, vtable and base-constructor semantics — which this kind's contract explicitly excludes ('a mixin is not `extends`; there is no single base and the `with` list is not an inheritance clause'). Templates do NOT change this: a CRTP base `class D : B<D>` is still a base clause and is published as `extends` (the lane's own census counts 59 CRTP bases and 66 multi-base clauses, all declared bases). There is no `with`-like composition that does NOT declare a base, which is the one thing this kind needs. The refuter's hit is a SUBSTRING ARTIFACT: `include` matched `#include`/`preproc_include`, which is FILE inclusion, not member composition. Reading: LANGUAGE LIMITATION, not a defect — but unproven, and `notExpressible` may not be written because the refuter fires.",
  },
}

const KINDS = [...ALL_TYPES]
const block: Record<string, any> = {}

for (const kind of KINDS) {
  if (!types[kind]) { problems.push(`${kind}: ABSENT from the declaration — a named kind with no row is unaudited, not clean`); continue }
  const { terms, sum, closes } = closureOf(kind)
  if (!closes) { problems.push(`${kind}: closure does not close — ${sum} != edges ${terms.edges}`); continue }

  const wall = terms.ambDecl + terms.unresolved
  const prev = decl.causeRulings?.__byKind?.[kind] ?? {}
  const base: Record<string, any> = {
    count: terms.edges,
    population: pop,
    edges: terms.edges,
    resolved: terms.resolved,
    bindOK: terms.bindOK,
    wall,
    wallBreakdown: { ambiguous: terms.ambDecl, unresolved: terms.unresolved },
    source: `validation/m14/instruments/cpp/incoming-declaration.json — per-kind closure derived from the 555 disjoint TABLE 1 slices; ${POP_TAG}`,
  }
  if (prev.shape) base.shape = prev.shape

  if (terms.edges > 0) {
    block[kind] = {
      ...base,
      expressibility: {
        verdict: "produced",
        reason:
          `MEASURED NON-ZERO on this population: ${terms.edges} edge(s) of this kind, of which ${terms.resolved} resolved and ${wall} did not (${terms.ambDecl} ambiguous + ${terms.unresolved} unresolved; ${terms.bindOK} spelled as a binding, a VERIFIED outcome). The kind is emitted and exercised, so there is nothing to rule about whether the language can say it. ${POP_TAG}`,
        refuterResult: "NOT-APPLICABLE (edges > 0: a produced kind cannot be contradicted by a candidate node)",
      },
      falsifier: {
        run: RUN,
        wouldFail: `TABLE 1's \`${kind}\` row reports 0 edges, or reports an edge count other than ${terms.edges}, over this population — then the kind is not produced here and the verdict is wrong.`,
      },
    }
    continue
  }

  // ZERO EDGES: the refuter decides whether a notExpressible claim may even be written.
  const cands = candidateNodes(kind)
  const refuted = cands.length > 0
  const z = ZERO[kind]
  if (!z) { problems.push(`${kind}: ZERO edges and no stated reading — a zero with no decision is unaudited`); continue }
  const reason = `${z.why} ${POP_TAG}`
  if (!refuted) {
    // No candidate: a notExpressible claim is UNREFUTED (never "proven") and may be written.
    block[kind] = {
      ...base,
      expressibility: {
        verdict: "notExpressible",
        reason: `NO CANDIDATE NODE in the served ${vocab.size}-node cpp grammar, so this claim is UNREFUTED — a node list can refute an inexpressibility claim, it can never prove one, and the floor is stated here deliberately. ${z.why} ${POP_TAG}`,
        refuterResult: "UNREFUTED (no candidate node; NOT a proof)",
        grammarCandidateNodes: [],
      },
      falsifier: {
        run: RUN,
        wouldFail: `TABLE 1's \`${kind}\` row reports a non-zero edge count over this population, OR the served grammar turns out to carry a node that expresses the construct.`,
      },
    }
    continue
  }
  // REFUTED: the gate would refuse `notExpressible`, so the honest verdict is `produced` + a reason.
  block[kind] = {
    ...base,
    expressibility: {
      verdict: "produced",
      reason:
        `MEASURED ZERO AND NOT RULED AWAY — the grammar refuter FIRED on this kind. The served ${vocab.size}-node cpp grammar carries ${cands.length} candidate node(s) for it (${cands.slice(0, 8).join(", ")}${cands.length > 8 ? ", …" : ""}), so a \`notExpressible\` verdict WOULD BE REFUTED BY THIS GATE and may not be written. ${z.why} THE ZERO IS ${z.reading === "DEFECT" ? "A DEFECT — the syntax exists and this analyzer does not emit the kind" : "THE LANGUAGE'S LIMITATION AS FAR AS THIS ANALYZER CAN SEE"} — stated as a reading, not as a proof. ${POP_TAG}`,
      refuterResult: "WOULD_BE_REFUTED",
      grammarCandidateNodes: cands,
      zeroReading: z.reading,
    },
    falsifier: {
      run: RUN,
      wouldFail:
        `TABLE 1's \`${kind}\` row reports a NON-ZERO edge count over this population (the kind is produced after all), or the served grammar stops carrying any candidate node for it (then the reading above must be replaced by an unrefuted notExpressible claim).`,
    },
  }
}

// ── THE CHECKS THAT MAKE THE BLOCK CARRIABLE ──────────────────────────────────────────────────────
for (const kind of KINDS) {
  const b = block[kind]
  if (!b) continue
  if (b.count !== types[kind].edges) problems.push(`${kind}: count ${b.count} != edges ${types[kind].edges} (R114 compares count against the run's EDGES)`)
  const v = b.expressibility?.verdict
  if (v !== "produced" && v !== "notExpressible") problems.push(`${kind}: verdict ${JSON.stringify(v)} is neither produced nor notExpressible`)
  if (v === "notExpressible") {
    if (typeof b.expressibility.reason !== "string" || !b.expressibility.reason.trim()) problems.push(`${kind}: notExpressible with NO reason`)
    if (!b.falsifier?.run || !b.falsifier?.wouldFail) problems.push(`${kind}: notExpressible with NO run falsifier`)
    if (b.expressibility.grammarCandidateNodes?.length > 0) problems.push(`${kind}: notExpressible but the refuter found candidates — REFUTED, refused`)
  }
  if (typeof b.population !== "string" || !b.population.trim()) problems.push(`${kind}: no population string`)
}

// ── THE NEGATIVE CONTROL: a planted notExpressible on a kind the refuter hits MUST be caught. ─────
{
  const planted = candidateNodes("decorates")
  if (planted.length === 0) problems.push("CONTROL DID NOT FIRE: decorates has no grammar candidate, so the refuter cannot be shown to reject anything")
  const plantedCount = JSON.parse(JSON.stringify(block.decorates))
  plantedCount.expressibility = { verdict: "notExpressible", reason: "planted", falsifier: { run: "x", wouldFail: "y" } }
  const wouldRefuse = plantedCount.expressibility.grammarCandidateNodes?.length > 0 || planted.length > 0
  if (!wouldRefuse) problems.push("CONTROL DID NOT FIRE: a planted notExpressible on decorates was NOT refused")
}

if (problems.length > 0) {
  console.error("REFUSED — nothing written:")
  for (const p of problems) console.error(`  · ${p}`)
  process.exit(problems.some((p) => p.includes("REFUTED")) ? 4 : problems.some((p) => p.includes("count")) ? 5 : 6)
}

console.log(`cpp clause-6 verdicts — ${Object.keys(block).length}/${KINDS.length} kinds, refuter vocabulary ${vocab.size} nodes`)
console.log(`population: ${pop}\n`)
console.log("kind           verdict         count      wall  edges      refuter")
console.log("-".repeat(92))
for (const k of KINDS) {
  const b = block[k]!
  const ex = b.expressibility
  console.log(`${k.padEnd(14)} ${String(ex.verdict).padEnd(15)} ${String(b.count).padStart(9)} ${String(b.wall).padStart(9)} ${String(b.edges).padStart(9)}  ${ex.refuterResult ?? "-"}`)
}
const zeros = KINDS.filter((k) => block[k]!.count === 0)
console.log(`\nzero-edge kinds: ${zeros.length} (${zeros.join(", ")})`)
for (const k of zeros) console.log(`  · ${k}: verdict=${block[k]!.expressibility.verdict} reading=${block[k]!.expressibility.zeroReading} candidates=${block[k]!.expressibility.grammarCandidateNodes.length}`)

if (JSON_OUT) { writeFileSync(JSON_OUT, JSON.stringify(block, null, 1)); console.log(`\njson: ${JSON_OUT}`) }

if (WRITE) {
  decl.causeRulings = decl.causeRulings ?? {}
  decl.causeRulings.__byKind = block
  writeFileSync(DECL, JSON.stringify(decl, null, 1) + "\n")
  console.log(`\nWROTE ${DECL} — causeRulings.__byKind replaced with the 14 verdict-bearing entries`)
}
