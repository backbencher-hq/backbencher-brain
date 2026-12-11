// ASK-018 — the non-code fallback, proved at the engine boundary.
//
// WHY THIS IS A SEPARATE PROBE FROM THE GATE. The gate proves the SHIPPED default
// over the real handler. This proves the FALLBACK MECHANISM itself, which is hard
// to observe through the handler on a corpus where the code pool usually clears
// the floor: a question has to be one where every code vector scores below
// DENSE_MODEL_FLOOR. Rather than hunt for such a question and hope, this calls
// `semanticVectorSearch` directly with a threshold ABOVE every possible cosine —
// the exact condition the fallback exists for — and asserts what the scan reports.
//
// Raising `similarityThreshold` to 1.0 means "nothing clears the floor". That is
// the honest way to test it: it is a PARAMETER of the engine, not a rewrite of it,
// and it puts the engine in the state the fallback branch is written for without
// pretending a particular sentence of English is that state.
//
// Run:
//   source validation/tools/bb_ask/work/ask-env.sh
//   npx tsx validation/tools/bb_ask/work/probe-noncode-fallback.mts
import { writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { getProjectId } from "../../../../src/util/project-id"
import { semanticVectorSearch } from "../../../../src/intelligence/search/semantic-search"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TARGET = process.env.SAMPLEAPP ?? "<corpus-root>/SampleApp"

const projectId = getProjectId(TARGET) as any
const QUERY = "where is the database schema defined"

let pass = 0
const failures: string[] = []
const checks: Array<{ name: string; ok: boolean; detail: string }> = []
function check(name: string, ok: boolean, detail: string) {
  checks.push({ name, ok, detail })
  if (ok) { pass++; console.log(`  ok: ${name}`) } else { failures.push(name); console.log(`  FAIL: ${name} — ${detail}`) }
}

// ── control: the code pool DOES clear the floor at the real threshold ────────
const normal = await semanticVectorSearch(projectId, QUERY, { maxResults: 3 })
check(
  "control: at the shipped threshold the scan reads the CODE pool",
  normal.scan.pool === "code",
  `pool=${normal.scan.pool} — the code pool is not the default, so the fallback is being measured against the wrong shape`,
)
check(
  "control: no fallback is claimed when the code pool answered",
  normal.scan.fallbackFromCodePool !== true,
  `fallbackFromCodePool=${normal.scan.fallbackFromCodePool} on an answer the code pool produced`,
)
check(
  "control: the pool size is published, so the answer can state a fraction",
  typeof normal.scan.poolRows === "number" && (normal.scan.poolRows ?? 0) > 0,
  `poolRows=${normal.scan.poolRows}`,
)

// ── the fallback: nothing in the code pool can clear the floor ──────────────
const forced = await semanticVectorSearch(projectId, QUERY, { maxResults: 3, similarityThreshold: 1.01 })
check(
  "fallback FIRES when the code pool has nothing above the floor",
  forced.scan.fallbackFromCodePool === true,
  `fallbackFromCodePool=${forced.scan.fallbackFromCodePool} — the code pool was a one-way door`,
)
check(
  "fallback DECLARES the full pool it actually read",
  forced.scan.pool === "all",
  `pool=${forced.scan.pool} — a full-pool scan reported as if it were code`,
)
check(
  "fallback publishes the FULL pool size, not the code pool size",
  typeof forced.scan.poolRows === "number" && (forced.scan.poolRows ?? 0) > (normal.scan.poolRows ?? 0),
  `full poolRows=${forced.scan.poolRows} did not exceed code poolRows=${normal.scan.poolRows} — the declared denominator is the code pool's`,
)

// ── the declaration reaches the ANSWER, not just the fact object ────────────
const { quickAnswer } = await import("../../../../src/intelligence/search/quick-answer")
// quickAnswer owns its own scan; the sentence is built from the same facts, so this
// asserts the PROSE path handles the flag rather than only the engine field.
const answer = await quickAnswer(projectId, QUERY, { limit: 3 })
const reason = answer.bounds.truncationReason ?? ""
check(
  "the answer's cap sentence is derived from the scan order (ASK-017 preserved)",
  /PSEUDO-RANDOM SAMPLE|prefix of the embedding table/i.test(reason),
  `truncationReason did not describe the window: "${reason.slice(0, 200)}"`,
)
check(
  "the answer states the sample FRACTION as a share of the pool",
  /\d+ of [\d,]+ .*vectors \(\d+\.\d+% of the pool\)/.test(reason),
  `no fraction in: "${reason.slice(0, 200)}"`,
)
check(
  "the answer declares the fallback when it happened, and only then",
  (answer.retrieval?.scanFallbackFromCodePool === true) === /fell back to the FULL pool/.test(reason),
  `field=${answer.retrieval?.scanFallbackFromCodePool} prose=${/fell back to the FULL pool/.test(reason)} — the text and the facts disagree`,
)

const result = {
  probe: "ASK-018 non-code fallback",
  at: new Date().toISOString(),
  target: TARGET,
  query: QUERY,
  controlScan: { pool: normal.scan.pool, poolRows: normal.scan.poolRows, scanned: normal.scan.scannedRows, fallback: normal.scan.fallbackFromCodePool ?? false },
  forcedScan: { pool: forced.scan.pool, poolRows: forced.scan.poolRows, scanned: forced.scan.scannedRows, fallback: forced.scan.fallbackFromCodePool ?? false },
  answerReason: reason,
  passed: pass,
  failed: failures.length,
  checks,
}
writeFileSync(path.join(HERE, "FALLBACK-PROBE.json"), JSON.stringify(result, null, 2))

console.log(`\nASK-018 fallback probe: ${failures.length === 0 ? "VERIFIED" : "RED"} (${pass}/${pass + failures.length} passed)`)
if (failures.length) process.exit(1)
