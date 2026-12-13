// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the planted-mutant prover for the bb_impact sweep gate.
//   Every mutant must turn verify-sweep-gate.ts RED, the file is then restored
//   from its in-memory bytes and the gate is shown GREEN again.
// WHICH TOOL IT SERVES — bb_impact.
// WHY IT IS SHAPED THIS WAY — a gate that cannot go red is not evidence. This
//   campaign has found eight such gates, so each mutant names the assertion it
//   must break and the run records the literal failure line it produced.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_impact/MUTANTS.json,
//   validation/tools/bb_impact/evidence/IMP-017-mutants.json.
// EDIT TOGETHER WHEN THIS FILE CHANGES — verify-sweep-gate.ts, src/lsp/impact.ts,
//   src/mcp/tools/bb_impact/handler.ts.
// CONTRACTS IT MUST NOT BREAK — restores source byte-exactly from memory; never
//   runs git; never writes outside its own evidence paths.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import { join } from "node:path"

const ROOT = join(import.meta.dirname, "../../../../..")
const IMPACT = join(ROOT, "src/lsp/impact.ts")
const HANDLER = join(ROOT, "src/mcp/tools/bb_impact/handler.ts")
const GATE = "validation/tools/bb_impact/work/sweep/verify-sweep-gate.ts"
const OUT = join(ROOT, "validation/tools/bb_impact/evidence/IMP-017-mutants.json")

type Mutant = {
  id: string
  defect: string
  file: string
  find: string
  replace: string
  expectGateFailIncludes: string
  /** Optional second edit in the same file, for a declaration that has a
   *  redundant independent derivation. A single-layer mutant that survives is a
   *  real measurement, not a pass: it proves the layer is redundant. */
  secondFind?: string
  secondReplace?: string
}

const MUTANTS: Mutant[] = [
  {
    id: "M-S1-absence-invented",
    defect: "an unknown symbol answers an empty impact set instead of a declared error",
    file: IMPACT,
    find: "      if (message.includes(\"not found\")) {\n        throw new Error(notFoundMessage(db, projectId, symbolName, memberFile))",
    replace: "      if (message.includes(\"not found\") && false) {\n        throw new Error(notFoundMessage(db, projectId, symbolName, memberFile))",
    expectGateFailIncludes: "refuses with the DECLARED absence shape",
  },
  {
    // TWO-LAYER mutant, recorded because the single-layer version SURVIVED and
    // that survivor is itself a measurement: `truncated`/`truncationReason` have
    // an independent second derivation below (the completeness walk re-derives
    // `truncated` from `counts.total !== impact.length`), so removing the early
    // declaration alone leaves the answer honest. Redundancy in a safety
    // declaration is good; a gate that cannot tell "redundant" from "absent" is
    // not. This mutant removes BOTH layers, which is the shape that would
    // actually ship a silent short page.
    id: "M-S2-budget-silent",
    defect: "the node budget cuts the set and BOTH the declaration and its re-derivation are suppressed, so the answer reads truncated:false",
    file: IMPACT,
    find: "    if (impact.length >= IMPACT_BUDGET.maxNodes) {\n      truncated = true\n      truncationReason = \"impact-node-budget-exhausted\"\n      break\n    }",
    replace: "    if (impact.length >= IMPACT_BUDGET.maxNodes) {\n      break\n    }",
    expectGateFailIncludes: "declares truncated:true with a reason",
    secondFind: "  if (provenComplete && !walkTimeBoundFired) {\n    truncated = false\n    truncationReason = null\n  }",
    secondReplace: "  if (provenComplete && !walkTimeBoundFired) {\n    truncated = false\n    truncationReason = null\n  }\n  if (impact.length >= IMPACT_BUDGET.maxNodes) { truncated = false; truncationReason = null }",
  },
  {
    id: "M-S3-filter-not-echoed",
    defect: "the applied relationship kinds are replaced by the engine default in the echo",
    file: IMPACT,
    find: "    relationshipTypes: [...relationshipTypes],",
    replace: "    relationshipTypes: [...IMPACT_REL_TYPES],",
    expectGateFailIncludes: "no returned row carries a kind the caller did not ask for",
  },
  {
    id: "M-S4-crosscopy-silent",
    defect: "the cross-copy declaration is dropped at the handler boundary",
    file: HANDLER,
    find: "        crossCopy: impact.crossCopy,",
    replace: "        crossCopy: null,",
    expectGateFailIncludes: "publishes crossCopy",
  },
  {
    id: "M-S5-scopestatement-silent",
    defect: "the plain-language scope statement is dropped",
    file: HANDLER,
    find: "        scopeStatement:\n          impact.crossCopy === null",
    replace: "        scopeStatement:\n          true",
    expectGateFailIncludes: "plain-language scope statement",
  },
  {
    // IMP-022. The live defect was a guard testing a reason the engine stopped
    // emitting, so `provenComplete` could be true on a depth-cut set. Restoring
    // the dead guard is exactly that defect: the check exists, it is spelled
    // correctly, and it can never fire.
    id: "M-S8-depth-guard-dead",
    defect: "the depth-cap guard tests a truncation reason the engine no longer emits, so a depth-cut answer declares itself complete",
    file: IMPACT,
    find: 'reasons.includes("caller-depth-cap-reached") || (result.summary as { depthCapped?: unknown } | undefined)?.depthCapped === true',
    replace: 'reasons.includes("caller-depth-cap-reached")',
    expectGateFailIncludes: "never claims its set is proven complete",
  },
  {
    id: "M-S9-depthcapped-not-forwarded",
    defect: "the engine's depthCapped flag never reaches the payload, so a reader cannot tell depth cut the answer",
    file: IMPACT,
    find: "      depthCapped: (summary as { depthCapped?: unknown } | undefined)?.depthCapped === true,",
    replace: "      depthCapped: false,",
    expectGateFailIncludes: "publishes the engine's depthCapped flag",
  },
  {
    // IMP-021. The pre-fix read forwarded the engine flag straight through, and
    // the engine set it for only three of the bounds — so a walk cut by the
    // FAN-OUT budget published `truncated: true` beside `false`. Freezing the
    // flag to false is that defect, exactly.
    id: "M-S7-lower-bounds-always-false",
    defect: "a bound-cut walk still declares its engine counts exact (the IMP-021 defect)",
    file: IMPACT,
    find: "      totalsAreLowerBounds: summary?.totalsAreLowerBounds === true,",
    replace: "      totalsAreLowerBounds: false,",
    expectGateFailIncludes: "never declares its engine counts exact",
  },
  {
    id: "M-S6-directcount-inflated",
    defect: "the direct count is inflated so it does not match an independent walk",
    file: IMPACT,
    find: "  const total = unmeasurable ? null : counts.total",
    replace: "  const total = unmeasurable ? null : counts.total + 7",
    expectGateFailIncludes: "agree with an independent SQL walk",
  },
]

function sha(p: string): string {
  return createHash("sha256").update(readFileSync(p)).digest("hex")
}

function runGate(): { code: number; out: string } {
  const r = spawnSync("npx", ["tsx", GATE], {
    cwd: ROOT,
    env: { ...process.env, BB_NO_AUTO_REFRESH: "1" },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}\n${r.stderr ?? ""}` }
}

const results: any[] = []
const preGreen = runGate()
console.log(`baseline gate: exit=${preGreen.code} ${/SWEEP GATE: GREEN/.test(preGreen.out) ? "GREEN" : "NOT GREEN"}`)
if (!/SWEEP GATE: GREEN/.test(preGreen.out)) {
  writeFileSync(OUT, JSON.stringify({ baseline: "NOT GREEN", results }, null, 2))
  console.log("REFUSING to run mutants: the gate is not green to begin with.")
  process.exit(1)
}

for (const m of MUTANTS) {
  const original = readFileSync(m.file, "utf8")
  const before = sha(m.file)
  if (!original.includes(m.find)) {
    console.log(`SKIP ${m.id}: anchor not found (the source moved; fix the anchor rather than the gate)`)
    results.push({ id: m.id, outcome: "ANCHOR-MISSING" })
    continue
  }
  try {
    let patched = original.replace(m.find, m.replace)
    if ((m as any).secondFind) {
      if (!original.includes((m as any).secondFind)) {
        console.log(`SKIP ${m.id}: second anchor missing`)
        results.push({ id: m.id, outcome: "SECOND-ANCHOR-MISSING" })
        continue
      }
      patched = patched.replace((m as any).secondFind, (m as any).secondReplace)
    }
    writeFileSync(m.file, patched)
    const red = runGate()
    const matched = red.out
      .split("\n")
      .filter((l) => l.startsWith("FAIL:") && l.includes(m.expectGateFailIncludes))
    const isRed = red.code !== 0 && matched.length > 0
    console.log(`${m.id}: exit=${red.code} ${isRed ? "RED ✓" : "NOT RED ✗"} ${matched[0]?.slice(0, 150) ?? red.out.split("\n").find((l) => l.startsWith("FAIL:"))?.slice(0, 150) ?? ""}`)
    results.push({ id: m.id, defect: m.defect, file: m.file.replace(ROOT + "/", ""), expectedFailure: m.expectGateFailIncludes, exitCode: red.code, matchedFailureLine: matched[0] ?? null, red: isRed })
  } finally {
    writeFileSync(m.file, original)
    const after = sha(m.file)
    console.log(`  restored ${m.file.replace(ROOT + "/", "")} byte-exact=${before === after}`)
  }
}

const postGreen = runGate()
console.log(`\nrestored gate: exit=${postGreen.code} ${/SWEEP GATE: GREEN/.test(postGreen.out) ? "GREEN" : "NOT GREEN"}`)
const allRed = results.filter((r) => r.red === true).length
writeFileSync(OUT, JSON.stringify({ baseline: "GREEN", mutants: MUTANTS.length, caught: allRed, restoredGreen: /SWEEP GATE: GREEN/.test(postGreen.out), results }, null, 2))
console.log(`\nMUTANTS: ${allRed}/${MUTANTS.length} caught · restored GREEN=${/SWEEP GATE: GREEN/.test(postGreen.out)} · wrote ${OUT.replace(ROOT + "/", "")}`)
process.exit(allRed === MUTANTS.length && /SWEEP GATE: GREEN/.test(postGreen.out) ? 0 : 1)
