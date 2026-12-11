// PATT-021: SENSITIVITY ANALYSIS — the same corpus under increasingly strict rules.
//
// The lead's objection is correct: one number hides which rule produced it. This
// computes the false-orphan rate under five nested definitions so a reader can see
// exactly how much of the claim rests on the lenient (name-attribution) assumption and
// how much survives without it.
//
//   R1 DECISIVE       name declared exactly once in the project, any real mention.
//                     No attribution assumption: a unique name cannot be confused.
//   R2 DECISIVE+LANG  R1 plus findings where a NAMED language construct explains the
//                     miss (interface dispatch, reflection, sort.Interface, build tag).
//                     Still no name-attribution assumption — the construct is read
//                     from the source, not inferred from a mention.
//   R3 +CONSUMER-AMB  plus ambiguous-name findings that have a CONSUMER-SHAPED mention
//                     (name( , .name( , &name , name{ , name[ , new name). This is the
//                     first rule that assumes the caller targets THIS declaration.
//   R4 +BARE-AMB      plus ambiguous-name findings cleared by a bare identifier.
//                     (The prior lane's lenient rule.)
//   R5 SAME-FILE      only findings whose sole evidence is inside the declaring file
//                     (the mechanism the ledger hypothesised for PATT-021).
import { readFileSync, writeFileSync } from "node:fs"

const OUT = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/work/patt021"
const v = JSON.parse(readFileSync(`${OUT}/verdicts.json`, "utf8"))
const c = JSON.parse(readFileSync(`${OUT}/constructs.json`, "utf8"))
const constructOf = new Map<string, string>()
for (const r of c.rows) constructOf.set(`${r.rule}|${r.file}|${r.line}`, r.construct)

const rows = v.rows.map((r: any) => ({ ...r, construct: constructOf.get(`${r.rule}|${r.file}|${r.line}`) ?? "NONE" }))
const N = rows.length

const langExplained = (r: any) => r.construct !== "NONE" && r.verdict !== "NO_EVIDENCE"
const decisive = (r: any) => r.verdict === "PROVEN_FALSE_ORPHAN"
const consumerAmb = (r: any) => r.band === "LIKELY_USED"
const anyCleared = (r: any) => r.verdict !== "NO_EVIDENCE"
const sameFileOnly = (r: any) => anyCleared(r) && (r.cross === 0 || r.cross === undefined) && (r.same ?? 0) > 0

function wilson(k: number, n: number, z = 1.96) {
  const p = k / n, d = 1 + (z * z) / n, cc = p + (z * z) / (2 * n)
  const s = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (cc - s) / d), Math.min(1, (cc + s) / d)]
}

// what the DEAD population looks like per rule (all 618)
const r1 = rows.filter(decisive).length
const r2 = rows.filter((r: any) => decisive(r) || langExplained(r)).length
const r3 = rows.filter((r: any) => decisive(r) || langExplained(r) || consumerAmb(r)).length
const r4 = rows.filter(anyCleared).length
const r5 = rows.filter(sameFileOnly).length

const rules = [
  ["R1 DECISIVE (unique name, any real mention)", r1],
  ["R2 R1 + named language construct", r2],
  ["R3 R2 + consumer-shaped ambiguous mention", r3],
  ["R4 R3 + bare ambiguous mention (lenient)", r4],
  ["R5 same-file evidence only", r5],
]

console.log(`population: ${N} Go orphan findings, bettercap (project 4c7590f1)\n`)
console.log("rule                                          FP/n         rate      95% CI")
for (const [name, k] of rules as Array<[string, number]>) {
  const [lo, hi] = wilson(k, N)
  console.log(`${name.padEnd(44)} ${String(k).padStart(4)}/${N}   ${(k / N * 100).toFixed(1).padStart(6)}%   ${(lo * 100).toFixed(1)}-${(hi * 100).toFixed(1)}%`)
}

// per-rule split (the two rules the tool emits are different products)
console.log("\nby rule, R1 and R4:")
for (const rule of ["orphaned_function", "orphaned_file"]) {
  const set = rows.filter((r: any) => r.rule === rule)
  const a = set.filter(decisive).length
  const b = set.filter(anyCleared).length
  console.log(`  ${rule}: n=${set.length}  R1 ${a} (${(a / set.length * 100).toFixed(1)}%)  R4 ${b} (${(b / set.length * 100).toFixed(1)}%)`)
}

writeFileSync(`${OUT}/sensitivity.json`, JSON.stringify({
  population: N, corpus: "bettercap 4c7590f1", language: "go",
  rules: Object.fromEntries(rules.map(([n, k]: any) => [n, { fp: k, n: N, rate: k / N, ci95: wilson(k, N) }])),
}, null, 1))
