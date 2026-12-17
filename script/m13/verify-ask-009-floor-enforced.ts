// script/m13/verify-ask-009-floor-enforced.ts
//
// ASK-009: the coverage floor was a DEAD enforcement point.
// ASK-012: and the gate that guarded it could not see the guard being neutered.
//
// `planEmbeddingSpaces()` computed `compareModel = null` for an under-covered
// configured space — the value the docs describe as "a project with <5%
// configured-space coverage can never return an undeclared keyword answer" — and
// NOTHING in the search path read it. The scan is gated by `queryModel` and
// `dimension`, which come from the embedding call, not from the plan. So the
// documented rule was a comment, and the vector route ran on a space the floor
// had just declared unusable.
//
// ── WHY THIS GATE WAS REWRITTEN (ASK-012) ───────────────────────────────────
// The first version of this gate asserted the fix by looking for SUBSTRINGS in
// source text: that `/spacePlan\s*&&\s*spacePlan\.compareModel === null/` appears,
// and that its `indexOf` comes before another string's. That is not a test of
// behaviour, and it was proved inadequate the direct way: changing the line to
//        if (false && spacePlan && spacePlan.compareModel === null) {
// — which disables the enforcement completely — left every string check passing
// and the gate GREEN at 16/16, while the live answer flipped back to
//        method=vector, scanned=8746/20000   (the shipped defect)
//
// A gate that survives its condition being deleted is not a gate. So the primary
// assertions here are now BEHAVIOURAL: the gate builds a real index whose
// configured space is below the floor, calls the REAL answer engine, and asserts
// the observable route it returns — `reason=configured-space-under-covered`,
// `scanned=0`. Neutering the condition changes that observable, so the gate goes
// red. The string checks are kept only as a SECONDARY "the branch still exists"
// witness, never as the proof.
//
// Run: npx tsx script/m13/verify-ask-009-floor-enforced.ts

import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { getProjectId } from "../../src/util/project-id"
import { indexProjectParallel, flushBackgroundEmbeddings } from "../../src/ast/parallel-indexer"
import { quickAnswer } from "../../src/intelligence/search/quick-answer"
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

console.log("ASK-009/012: the coverage floor is an ENFORCED gate, proved by BEHAVIOUR\n")

// ── 1. the plan's verdict, on the numbers measured on the read-only index ────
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
check("it measures the coverage it refused on", Math.abs(underCovered.configuredCoverage - 146 / 262_907) < 1e-9, String(underCovered.configuredCoverage))
check("it declares a pending backfill", underCovered.pendingBackfill === true)
check("the floor is 5% as documented", MIN_CONFIGURED_SPACE_COVERAGE === 0.05, String(MIN_CONFIGURED_SPACE_COVERAGE))

// Negative control: a space ABOVE the floor must still be compared in, so the gate
// cannot be satisfied by a tool that refuses everything.
const covered = planEmbeddingSpaces({
  configuredModel: "m",
  localModel: "local-word-vectors-v3",
  symbolCount: 1_000,
  spaces: [{ model: "m", dimension: 4096, entities: 500 }],
})
check("[negative control] a space AT/ABOVE the floor is still compared in", covered.compareModel === "m", String(covered.compareModel))

// ── 2. BEHAVIOURAL: the real answer engine routes to the guarded reason ──────
// A local, deterministic, OpenAI-compatible /embeddings stub — the same fixture
// `script/verify-ask-honesty.ts` uses. Nothing leaves the machine, no key needed.
function stubVector(text: string): number[] {
  const v = new Array(8).fill(0.1)
  for (const ch of text.toLowerCase()) v[ch.charCodeAt(0) % 8] += 1
  const norm = Math.sqrt(v.reduce((a, b) => a + b * b, 0))
  return v.map((x) => x / norm)
}
const embeddingServer = createServer((req, res) => {
  if (req.url === "/embeddings" && req.method === "POST") {
    let raw = ""
    req.on("data", (chunk) => (raw += chunk))
    req.on("end", () => {
      try {
        const body = JSON.parse(raw)
        const inputs = Array.isArray(body.input) ? body.input : [body.input]
        const data = { model: body.model, data: inputs.map((t: string) => ({ embedding: stubVector(String(t)), index: 0 })), usage: { total_tokens: inputs.length } }
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(JSON.stringify(data))
      } catch (e: any) {
        res.writeHead(400)
        res.end(JSON.stringify({ error: e?.message ?? "bad request" }))
      }
    })
    return
  }
  res.writeHead(404)
  res.end("not found")
})
await new Promise<void>((resolve) => embeddingServer.listen(0, "127.0.0.1", resolve))
const stubPort = (embeddingServer.address() as any).port

process.env.BB_EMBEDDING_BASE_URL = `http://127.0.0.1:${stubPort}`
process.env.BB_EMBEDDING_API_KEY = "ask-009-stub"
process.env.BB_EMBEDDING_MODEL = "ask-009-stub-8d"
delete process.env.BB_EMBEDDING_DISABLED

// A fixture with MANY symbols and only a FEW embedded, so the configured space sits
// under the floor exactly as SampleApp does. The stub embeds during indexing, so we
// index normally and then DELETE most vectors to create the under-covered shape —
// that is the real condition, not a macro.
// The index must live in an ISOLATED data dir: writing into ~/.bb would pollute the
// user's real store, and ~/.bb is read-only for this gate. Set before any DB access.
const fixture = mkdtempSync(path.join(tmpdir(), "bb-ask-009-"))
const dataDir = path.join(fixture, ".bb-data")
mkdirSync(dataDir, { recursive: true })
process.env.BB_DATA_DIR = dataDir
const projectId = getProjectId(fixture)
mkdirSync(path.join(fixture, "src"), { recursive: true })
for (let i = 0; i < 40; i++) {
  writeFileSync(
    path.join(fixture, "src", `unit_${i}.ts`),
    `export function handler${i}(input: string): string { return input + "${i}" }\nexport function helper${i}(value: number): number { return value * ${i} }\n`,
  )
}
await indexProjectParallel(projectId, fixture, {})
await flushBackgroundEmbeddings()

// Force the under-covered shape: keep 1 vector, drop the rest. Coverage becomes
// ~1/N, far below the 5% floor, whatever N the indexer produced.
const { BrainDatabase } = await import("../../src/brain/database")
{
  const raw: any = await BrainDatabase.getRawInstance(projectId)
  const rows = raw.prepare("SELECT id FROM brain_semantic_embedding WHERE project_id = ? ORDER BY id").all(projectId) as Array<{ id: string }>
  if (rows.length > 1) {
    const keep = rows[0].id
    raw.prepare("DELETE FROM brain_semantic_embedding WHERE project_id = ? AND id <> ?").run(projectId, keep)
  }
}

// The observable: which reason the answer engine reports.
const res: any = await quickAnswer(projectId, "handler input", { limit: 5 })
const reason = res?.retrieval?.fallbackReason ?? "(absent)"
const scanned = res?.retrieval?.scannedRows ?? null

check(
  "BEHAVIOUR: an under-covered configured space answers under its OWN reason",
  reason === "configured-space-under-covered",
  `reason=${reason}`,
)
check(
  "BEHAVIOUR: no embedding row was read (the verdict decides BEFORE the scan)",
  scanned === 0,
  `scanned=${scanned}`,
)

// The answer TEXT must state the measured cause, not a generic fallback.
const text = String(res?.answer ?? "")
check("the answer states the configured space is under-covered", /the configured embedding space covers only/.test(text), text.slice(0, 140))
check("the answer says the vector route was NOT run", /The vector route was therefore NOT run/.test(text))
check("the answer does not claim the query found no close match", !/close match in the embedded part/.test(text))
check("the answer names the remedy as a backfill", /backfill/i.test(text))

// ── 3. SECONDARY: the branch still exists in source ─────────────────────────
// These are witnesses, not the proof. Behaviour above is the proof.
check(
  "witness: the search path consults `compareModel` before the scan",
  /if \(spacePlan && spacePlan\.compareModel === null\)/.test(src),
)
check(
  "witness: the refusal precedes the embedding-row query",
  // Anchor on the scan's own query construction (`runScan` builds `from`), not on a
  // verbatim layout that a refactor may reflow. Both sites must be present, and the
  // refusal must come first.
  (() => {
    const refusalAt = src.search(/spacePlan\.compareModel === null/)
    const scanAt = src.search(/const from\s*=\s*\n\s*"FROM brain_semantic_embedding "/)
    return refusalAt >= 0 && scanAt >= 0 && refusalAt < scanAt
  })(),
)

// ── 4. no-vector-above-threshold keeps its true meaning ────────────────────
check(
  "no-vector-above-threshold still means a comparison happened",
  /case "no-vector-above-threshold":\s*\n\s*return \{\s*\n\s*compared: true/.test(answer),
)

// ── 5. the reason is documented in the cause table, not the unlisted default ─
check(
  "the reason is reachable from the answer engine's cause table",
  answer.indexOf('case "configured-space-under-covered"') < answer.indexOf("does not claim which cause applies"),
)

await new Promise<void>((resolve) => embeddingServer.close(() => resolve()))
rmSync(fixture, { recursive: true, force: true })

console.log(`\n${checks - failures}/${checks} passed${failures ? `, ${failures} failed` : ""}`)
console.log(failures === 0 ? "ASK-009: PASS" : `ASK-009: FAIL (${failures})`)
process.exit(failures === 0 ? 0 : 1)
