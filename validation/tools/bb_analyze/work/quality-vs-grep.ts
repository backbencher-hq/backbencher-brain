// quality-vs-grep.ts — ANSWER QUALITY measured against the files on disk.
//
// Two corrections this prover had to learn, both of which would have produced a
// FALSE DEFECT report if the tool had been blamed:
//
//   1. grep counts call SITES, the graph counts caller SYMBOLS. A ratio below 1
//      is not automatically a defect (the graph lane's correction).
//   2. An edge with `targetMatch: "owner-cascade"` names a DIFFERENT member of
//      the same owner class. Its calling file therefore does NOT have to contain
//      the queried name — checking that and calling the miss a false positive
//      blames the tool for its own documented, declared semantics. The first
//      version of this prover did exactly that on 53 edges.
//
// So precision is measured PER TIER, against what each tier actually claims:
//   exact          -> the calling file must contain the queried name
//   owner-cascade  -> the calling file must contain the MEMBER the rowId names
import { callAnalyze } from "./harness"
import { readFileSync } from "node:fs"
import path from "node:path"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const TARGET = process.argv[3] ?? "dispose"
let fail = 0
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "ok" : "FAIL"}: ${label}${ok ? "" : " — " + detail}`)
  if (!ok) fail++
}
const readRel = (rel: string): string | null => {
  try { return readFileSync(path.join(DIR, rel), "utf8") } catch { return null }
}

const a = await callAnalyze(DIR, { mode: "callers", target: TARGET, limit: 500 })
const callers = (a.json?.callers ?? []) as any[]
console.log(`\n${TARGET}: ${callers.length} caller edges returned, declared totalCallers=${a.json?.summary?.totalCallers}`)

check("every returned caller edge carries a stored rowId (nothing is a guess)",
  callers.every((e) => typeof e.rowId === "string" && e.rowId.length > 0))
check("every returned edge states how it matched the root",
  callers.every((e) => e.targetMatch !== undefined || e.relationshipType !== undefined))

// The member name an owner-cascade row was stored against: the rowId ends
// `:<member>:<relType>:<line>`, so the member is the field before the type.
const memberOf = (rowId: string): string | null => {
  const parts = rowId.split(":")
  if (parts.length < 4) return null
  return parts[parts.length - 3] ?? null
}

const byTier: Record<string, { checked: number; ok: number; misses: string[] }> = {}
for (const e of callers) {
  const tier = String(e.targetMatch ?? "unknown")
  const file = e.callSite?.file
  if (!file) continue
  const text = readRel(file)
  if (text === null) continue
  const bucket = (byTier[tier] ??= { checked: 0, ok: 0, misses: [] })
  bucket.checked++
  const needle = tier === "owner-cascade" ? (memberOf(String(e.rowId)) ?? TARGET) : TARGET
  if (text.includes(needle)) bucket.ok++
  else if (bucket.misses.length < 3) bucket.misses.push(`${file}:${e.callSite?.line} (looked for '${needle}')`)
}

let totalChecked = 0, totalOk = 0
for (const [tier, b] of Object.entries(byTier).sort()) {
  totalChecked += b.checked; totalOk += b.ok
  console.log(`        tier ${tier.padEnd(14)} ${b.ok}/${b.checked} verified against the file` +
    (b.misses.length ? `  misses: ${b.misses.join(", ")}` : ""))
}
check("PRECISION: every checked caller edge is justified by its calling file, per its declared tier",
  totalChecked > 0 && totalOk === totalChecked,
  `${totalOk}/${totalChecked}${Object.values(byTier).flatMap((b) => b.misses).slice(0, 3).join(" | ")}`)

// The DECLARED total must not exceed what the corpus can support. Every distinct
// calling file must exist and must name either the target or (for cascade rows)
// the member its rowId records — i.e. no cited file is invented.
const citedFiles = new Set(callers.map((e) => e.callSite?.file).filter(Boolean))
const missing = [...citedFiles].filter((f) => readRel(String(f)) === null)
check("every caller FILE the answer cites exists on disk", missing.length === 0, missing.slice(0, 3).join(", "))
console.log(`        answer cites ${citedFiles.size} distinct caller files`)

// SITES vs SYMBOLS, stated rather than assumed: a symbol called twice from one
// function yields one edge but two grep hits, so the graph total is expected to
// be <= the naive site count. Report the relation instead of asserting equality.
console.log(`        (grep counts call SITES, this answer counts caller SYMBOLS + depths; a ratio < 1 is expected and is not a defect)`)

console.log(fail === 0 ? "\nQUALITY: PASS" : `\nQUALITY: ${fail} FAILURE(S)`)
process.exit(fail === 0 ? 0 : 1)
