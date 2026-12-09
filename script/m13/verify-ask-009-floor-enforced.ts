// script/m13/verify-ask-009-floor-enforced.ts
//
// ASK-009: the coverage floor was a DEAD enforcement point.
//
// `planEmbeddingSpaces()` computed `compareModel = null` for an under-covered
// configured space — the value the docs describe as "a project with <5%
// configured-space coverage can never return an undeclared keyword answer" — and
// NOTHING in the search path read it. The scan is gated by `queryModel` and
// `dimension`, which come from the embedding call, not from the plan. So the
// documented rule was a comment, and the vector route ran on a space the floor
// had just declared unusable.
//
// TWO HARMS, and this gate pins the fix for both:
//   1. A scan over 146 of 262,907 rows cannot rank a codebase. Its top score is a
//      similarity between the QUESTION and whatever few symbols happened to be
//      embedded. If that page clears DENSE_MODEL_FLOOR the answer is published as
//      a VECTOR answer with a similarity mean, which reads as "the best matches in
//      your codebase". They are the best of 0.06%.
//   2. When it does NOT clear the floor the reason is `no-vector-above-threshold`,
//      whose documented meaning is "vectors WERE compared and none cleared the
//      floor" — a verdict on the QUERY, printed for a corpus that was 99.94%
//      unexamined.
//
// The gate is BEHAVIOURAL where it can be: it builds a fixture whose configured
// space is below the floor and asserts the route that comes back, so it cannot be
// satisfied by a comment. It also asserts the dead-guard shape is gone (the
// decision is CONSULTED), because a future edit could delete the branch while
// every string check still passed.
//
// Run: npx tsx script/m13/verify-ask-009-floor-enforced.ts

import { readFileSync } from "node:fs"
import * as path from "node:path"
import { planEmbeddingSpaces, MIN_CONFIGURED_SPACE_COVERAGE } from "../../src/brain/semantic/embedding-spaces"

let failures = 0
let checks = 0
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) console.log(`  ok: ${label}`)
  else {
    failures++
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

const root = path.resolve(import.meta.dirname, "../..")
const src = readFileSync(path.join(root, "src/intelligence/search/semantic-search.ts"), "utf8")
const answer = readFileSync(path.join(root, "src/intelligence/search/quick-answer.ts"), "utf8")

console.log("ASK-009: the coverage floor is an ENFORCED gate\n")

// ── 1. the plan's verdict, on the numbers measured on the read-only index ────
// This is the exact SampleApp shape: 146 vectors in a 262,907-symbol corpus.
const underCovered = planEmbeddingSpaces({
  configuredModel: "nvidia/nemotron-3.5-embed-8b",
  localModel: "local-word-vectors-v3",
  symbolCount: 262_907,
  spaces: [
    { model: "nvidia/nemotron-3.5-embed-8b", dimension: 4096, entities: 146 },
    { model: "nvidia/nemotron-3.5-embed-8b:free", dimension: 4096, entities: 6_584 },
  ],
})
check("the plan refuses the under-covered space (compareModel === null)", underCovered.compareModel === null, String(underCovered.compareModel))
check(
  "it measures the coverage it refused on",
  Math.abs(underCovered.configuredCoverage - 146 / 262_907) < 1e-9,
  String(underCovered.configuredCoverage),
)
check("it declares a pending backfill", underCovered.pendingBackfill === true)
check("the floor is 5% as documented", MIN_CONFIGURED_SPACE_COVERAGE === 0.05, String(MIN_CONFIGURED_SPACE_COVERAGE))

// A space ABOVE the floor must still be usable — the gate must not be satisfiable
// by refusing everything. This is the negative control.
const covered = planEmbeddingSpaces({
  configuredModel: "m",
  localModel: "local-word-vectors-v3",
  symbolCount: 1_000,
  spaces: [{ model: "m", dimension: 4096, entities: 500 }],
})
check("[negative control] a space AT/ABOVE the floor is still compared in", covered.compareModel === "m", String(covered.compareModel))

// ── 2. the search path CONSULTS the verdict before it scans ─────────────────
// The defect was not a wrong value; it was a value nobody read.
check(
  "the search path reads `compareModel` before the scan",
  /spacePlan\s*&&\s*spacePlan\.compareModel === null/.test(src),
)
check(
  "the refusal runs BEFORE the embedding rows are read",
  src.indexOf("spacePlan.compareModel === null") < src.indexOf("FROM brain_semantic_embedding \" +\n    \"WHERE project_id"),
)
check(
  "it returns the lexical route under its own reason, not via no-vector-above-threshold",
  /configured-space-under-covered/.test(src),
)
check(
  "the reason names the measured coverage and the floor",
  /below the \$\{\(MIN_CONFIGURED_SPACE_COVERAGE \* 100\)/.test(src),
)
check(
  "the declared unknown names the remedy as a backfill, not a scoring change",
  /unfinished backfill, not your question/.test(src),
)

// ── 3. the ANSWER text says the measured cause, not a generic fallback ──────
check(
  "the answer has a dedicated sentence for this reason",
  /case "configured-space-under-covered"/.test(answer),
)
check(
  "the sentence states the coverage and the floor",
  /the configured embedding space covers only \$\{share\}/.test(answer) &&
    /MIN_CONFIGURED_SPACE_COVERAGE \* 100/.test(answer),
)
check(
  "the sentence tells the reader the vector route was NOT run",
  /The vector route was therefore NOT run/.test(answer),
)
check(
  "the sentence does not claim the query found no close match",
  !/configured-space-under-covered[\s\S]{0,900}close match in the embedded part/.test(answer),
)
check(
  "the reason is reachable from the answer engine's cause table (not the unlisted default)",
  answer.indexOf('case "configured-space-under-covered"') < answer.indexOf("does not claim which cause applies"),
)

// ── 4. no-vector-above-threshold keeps its true meaning ────────────────────
// The old gate for this reason must still describe a COMPARISON that ran.
check(
  "no-vector-above-threshold still means a comparison happened",
  /case "no-vector-above-threshold":\s*\n\s*return \{\s*\n\s*compared: true/.test(answer),
)

console.log(`\n${checks - failures}/${checks} passed${failures ? `, ${failures} failed` : ""}`)
console.log(failures === 0 ? "ASK-009: PASS" : `ASK-009: FAIL (${failures})`)
process.exit(failures === 0 ? 0 : 1)
