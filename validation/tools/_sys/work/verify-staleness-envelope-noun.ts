// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the noun/count correctness check for `buildStalenessEnvelope`,
//   the SHARED helper every read tool uses to render its remediation sentence.
// WHICH TOOL IT SERVES — systemic (src/brain/freshness.ts), used by all read tools.
// WHERE ITS EVIDENCE LIVES — printed to stdout; exit 0 = every case agrees.
//
// WHY IT EXISTS — DOC-015's shared-file finding. The helper computed
//   `staleish = stale + missing` and then said "${staleish} stale", so a DELETED
//   file was reported as "1 stale in this file". The counts were always right and
//   only the noun was wrong, which is exactly why no numeric assertion caught it:
//   every number in the sentence was correct. The wrong noun also names the wrong
//   FIX — a stale file is repaired by reindexing, a missing one is gone.
//
// HOW IT PROVES THE FIX — each case pins BOTH the count and the word, and the
//   "both present" case requires the two words to appear separately rather than
//   one standing for the pair. A mutant that renders `missing` as `stale` fails
//   the "missing only" case and the "both" case.

import { buildStalenessEnvelope } from "../../../../src/brain/freshness"

const base = { fresh: 3, staleRatio: 0, freshnessMode: "complete" as const }

type Case = { label: string; summary: Record<string, unknown>; mustInclude: string[]; mustExclude: string[] }

const CASES: Case[] = [
  { label: "stale only",   summary: { ...base, stale: 1, missing: 0 }, mustInclude: ["1 stale"], mustExclude: ["missing"] },
  { label: "missing only", summary: { ...base, stale: 0, missing: 1 }, mustInclude: ["1 missing"], mustExclude: ["stale"] },
  { label: "both present", summary: { ...base, stale: 2, missing: 1 }, mustInclude: ["2 stale", "1 missing"], mustExclude: [] },
  { label: "clean",        summary: { ...base, stale: 0, missing: 0 }, mustInclude: [], mustExclude: ["stale", "missing"] },
]

let failures = 0
for (const c of CASES) {
  const env = buildStalenessEnvelope(c.summary as never, { kind: "file", path: "src/x.ts" })
  const text = env.remediation
  const included = c.mustInclude.every((w) => text.includes(w))
  const excluded = c.mustExclude.every((w) => !text.includes(w))
  const cleanCase = c.mustInclude.length === 0 ? text === "" : true
  const ok = included && excluded && cleanCase
  if (!ok) failures++
  console.log(`${ok ? "ok  " : "FAIL"} ${c.label.padEnd(13)} -> ${JSON.stringify(text.slice(0, 78))}`)
  if (!ok) console.log(`      must include ${JSON.stringify(c.mustInclude)}, must exclude ${JSON.stringify(c.mustExclude)}`)
}

// The DIR scope shares the same phrase, so assert it too rather than only the file
// path — a fix applied to one branch and not the other is the GRPH-009 shape.
const dirEnv = buildStalenessEnvelope({ ...base, stale: 0, missing: 2 } as never, { kind: "dir" })
const dirOk = dirEnv.remediation.includes("2 missing")
if (!dirOk) failures++
console.log(`${dirOk ? "ok  " : "FAIL"} dir scope     -> ${JSON.stringify(dirEnv.remediation.slice(0, 78))}`)

console.log(`\nENVELOPE NOUN: ${failures === 0 ? "PASS" : failures + " FAILED"} (${CASES.length + 1} cases)`)
process.exit(failures === 0 ? 0 : 1)
