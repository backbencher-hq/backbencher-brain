// UNIQ-001 GATE — the fallback arm must NOT echo a sentence into a name-index query, and the
// exact-name arm must still name the lookup door. BOTH ARMS, one gate, because the two fixes are
// mirrors of each other and a gate that proves only one can be satisfied by breaking the other.
//
// THE DEFECT (UNIQ-001, pre-existing from 1759002ee, 2026-12-08). The fallback arm emitted:
//     — Use bb_search for precise symbol lookup: "bb_search(query='<the caller's whole sentence>')"
// `bb_search` matches symbol NAMES. A natural-language sentence is not a name, so that command
// returns nothing — MEASURED: 3 of 3 NL probes answer `totalMatches=0`. It costs the reader a
// round trip and teaches the wrong door. It is the same "forced" failure ASK-019 was scoped to
// avoid, on the arm ASK-019 deliberately did not touch.
//
// WHAT IS ASSERTED, and why each clause is needed:
//   1. NO SENTENCE ECHO. The fallback answer must not contain `bb_search(query='<the query>')`
//      where the argument is the whole question. Asserted by looking for the query string itself
//      inside a bb_search argument, which is the exact shape of the defect.
//   2. ANY SUGGESTED QUERY MUST RESOLVE. If the answer suggests `bb_search(query='X')`, then X
//      must actually match symbols — otherwise the fix has replaced one dead pointer with
//      another. Measured live through the real bb_search door, not assumed from the shape.
//   3. THE FILE-READ CAPABILITY SURVIVES. `mode="file"` is a real capability and UNIQ-001 does
//      not touch it; dropping it would be fixing one pointer by removing another.
//   4. THE EXACT-NAME ARM STILL NAMES THE DOOR (ASK-019's clause). This is the coexistence proof:
//      the two arms carry DIFFERENT clauses for DIFFERENT reasons, and neither may absorb the
//      other.
//
// Run:
//   source validation/tools/bb_ask/work/ask-env.sh
//   BB_NO_AUTO_REFRESH=1 bun run validation/tools/bb_ask/work/verify-uniq001-search-pointer.mts
// Exit 1 on any failure; exit 2 when the corpus cannot produce the two arms (vacuous).
import { spawnSync } from "node:child_process"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const TARGET = process.env.UNIQ_TARGET ?? "<corpus-root>/bettercap"
const NL_QUERY = process.env.UNIQ_NL ?? "where is the HTTP proxy ssl stripper"
const EXACT_QUERY = process.env.UNIQ_EXACT ?? "cookietracker"

const runTool = (tool: string, args: Record<string, unknown>, extraEnv: Record<string, string> = {}): string =>
  `${spawnSync("node", ["bin/bb", "tool", tool, "--dir", TARGET, "--args", JSON.stringify(args)], {
    cwd: REPO, encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1", ...extraEnv }, timeout: 600_000, maxBuffer: 32e6,
  }).stdout ?? ""}`

const failures: string[] = []

// ── ARM 1 · FALLBACK (a natural-language question) ─────────────────────────────────────
// FORCE THE FALLBACK ARM. The clause under test is emitted only on the fallback/lexical path.
// Measured problem with the first version of this gate: the vector route answered and the
// clause was never exercised, so "0 suggested queries resolve" passed VAQUOUSLY — a green run
// that proved nothing about the defect. A 1 ms embedding ceiling guarantees the provider
// cannot answer, which is the same mechanism the shipped 2000 ms default hits under load.
const fallback = runTool("bb_ask", { query: NL_QUERY }, { BB_EMBEDDING_TIMEOUT_MS: "1" })
const method = /method=([a-z-]+)/.exec(fallback)?.[1] ?? null
console.log(`ARM fallback: method=${method}`)
if (method === "exact-name") {
  console.error(`UNIQ-001: VACUOUS — the NL probe routed to exact-name (got ${method}); use a real question`)
  process.exit(2)
}
if (method === "vector") {
  // Try once more with a degenerate ceiling: the clause lives on the fallback arm only.
  const forced = runTool("bb_ask", { query: NL_QUERY }, { BB_EMBEDDING_TIMEOUT_MS: "1" })
  const forcedMethod = /method=([a-z-]+)/.exec(forced)?.[1] ?? null
  if (forcedMethod === "vector") {
    console.error(
      "UNIQ-001: VACUOUS — the vector route answered and the fallback clause was never exercised, " +
        "so this run proves nothing about UNIQ-001. Re-run with a provider ceiling low enough to " +
        "force the fallback (BB_EMBEDDING_TIMEOUT_MS=1) — a silent pass here would be vacuous.",
    )
    process.exit(2)
  }
}

// (1) the sentence must not appear as a bb_search ARGUMENT
const sentenceEcho = new RegExp(`bb_search\\(query=['"]${NL_QUERY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}['"]\\)`)
if (sentenceEcho.test(fallback)) {
  failures.push(`the fallback arm ECHOES the whole sentence as a bb_search query (MUTANT: sentence echo restored)`)
}

// (2) every suggested query must RESOLVE — measured through the real door, not assumed
const suggested = [...fallback.matchAll(/bb_search\(query='([^']*)'\)/g)].map((m) => m[1]).filter(Boolean)
console.log(`ARM fallback: suggested queries = ${JSON.stringify(suggested)}`)
for (const q of suggested) {
  const out = runTool("bb_search", { query: q, limit: 1 })
  const total = Number(/totalMatches=(\d+)/.exec(out)?.[1] ?? 0)
  console.log(`    bb_search(query='${q}') -> totalMatches=${total}`)
  if (total <= 0) {
    failures.push(`the fallback arm suggests bb_search(query='${q}') but it returns totalMatches=0 — a dead pointer`)
  }
}

// (3) the file-read capability must survive
if (!/mode="file"/.test(fallback)) {
  failures.push(`the fallback arm dropped the bb_search mode="file" file-read capability, which UNIQ-001 does not touch`)
}

// ── ARM 2 · EXACT NAME (ASK-019's clause must still be there) ──────────────────────────
const exact = runTool("bb_ask", { query: EXACT_QUERY })
const exactMethod = /method=([a-z-]+)/.exec(exact)?.[1] ?? null
console.log(`ARM exact-name: method=${exactMethod}`)
if (exactMethod !== "exact-name") {
  console.error(`UNIQ-001: VACUOUS — the exact-name probe did not route to exact-name (got ${exactMethod})`)
  process.exit(2)
}
if (!exact.includes("If you meant to look a NAME up")) {
  failures.push(`ASK-019's clause is GONE from the exact-name arm — the two fixes must coexist`)
}

console.log("")
if (failures.length) {
  console.error(`UNIQ-001 SEARCH POINTER: FAIL (${failures.length})`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log(`UNIQ-001 SEARCH POINTER: PASS — no sentence echo; ${suggested.length} suggested quer${suggested.length === 1 ? "y" : "ies"} resolve${suggested.length === 1 ? "s" : ""}; file-read kept; ASK-019 clause intact`)
