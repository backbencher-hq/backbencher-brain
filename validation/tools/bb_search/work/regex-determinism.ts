// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the determinism gate for bb_search `regex:true`: it runs
//   the SAME trivial matching pattern through the REAL MCP stdio door, in a
//   FRESH server process, N consecutive times, and fails unless every single
//   run reports the same, complete match set with no truncation.
// WHICH TOOL IT SERVES — bb_search (read; `regex:true`).
// WHY IT IS SHAPED THIS WAY — SRCH-001 is a nondeterminism defect: one green
//   run proves nothing. The failure mode (the scan budget killed by
//   worker/module start-up instead of by the pattern) appears on a LOADED
//   machine, so the gate (a) samples many consecutive runs and (b) runs them
//   concurrently, which reproduces the contention that caused the reported
//   3–4 of 10 flips. It asserts the EXACT match set, not merely "not empty":
//   a partially scanned page with the same total would otherwise pass.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_search/audit/regex-determinism*.json.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/search/regex-scan-worker.ts,
//   src/intelligence/search/regex-search.ts, script/verify-search-modes.ts (S1).
// CONTRACTS IT MUST NOT BREAK — a green run must mean "N consecutive identical,
//   complete answers" and nothing weaker; a run that throws counts as a failure,
//   never as a skip.
//
// Usage:
//   BB_DATA_DIR=... BB_NO_AUTO_REFRESH=1 npx tsx \
//     validation/tools/bb_search/work/regex-determinism.ts <projectDir> <runs> [out.json]
// Exit code 0 = every run identical and complete; 1 = at least one disagreement.
// ─────────────────────────────────────────────────────────────────────────────

import { writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const projectDir = process.argv[2]
const runs = Number(process.argv[3] ?? 10)
const outPath = process.argv[4] ?? ""
if (!projectDir) {
  console.error("usage: regex-determinism.ts <projectDir> <runs> [out.json]")
  process.exit(2)
}
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")

// One trivial, anchored pattern over a handful of names must never be cut short.
// `^handle.*` matches exactly `handleRequest` and `handleResponse` in the
// fixture project (src/app.ts) — a KNOWN, asserted match set.
const QUERY = "^handle.*"
const EXPECTED = ["handleRequest", "handleResponse"]

type Run = {
  run: number
  totalMatches: number | null
  returned: number | null
  truncated: boolean | null
  truncationReason: string | null
  matched: string[]
  ms: number
  thrown?: string
}

const parseMatchSet = (text: string): { totalMatches: number | null; returned: number | null; truncated: boolean | null; truncationReason: string | null; matched: string[] } => {
  // A result line is `<symbolName> [<symbolType>] <relativePath>:<line> (<language>)`
  // possibly followed by ` [STALE]`. Everything else (footer, snippets, the
  // "no results for" prose) is not a result. Parsed structurally — the match-set
  // line itself starts with `[`, so it is excluded by requiring a name before the
  // first ` [`.
  const matched = text
    .split("\n")
    .filter((line) => line.includes("] ") && line.includes(":") && !line.startsWith("[") && !line.startsWith(" "))
    .map((line) => line.split(" [")[0]!.trim())
    .filter((name) => name.length > 0)
  const setLine = text.split("\n").find((line) => line.startsWith("[match-set]")) ?? ""
  const field = (name: string): string | null => {
    const parts = setLine.split(" ")
    for (const part of parts) if (part.startsWith(name + "=")) return part.slice(name.length + 1)
    return null
  }
  const total = field("totalMatches")
  const returned = field("returned")
  const truncated = field("truncated")
  return {
    totalMatches: total === null ? null : Number(total),
    returned: returned === null ? null : Number(returned),
    truncated: truncated === null ? null : truncated === "true",
    truncationReason: field("truncationReason"),
    matched,
  }
}

async function oneRun(run: number): Promise<Run> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(repoRoot, "bin", "bb"), "mcp", "--dir", projectDir],
    cwd: repoRoot,
    stderr: "pipe",
    // The SDK sanitizes the child environment; BB_DATA_DIR must survive or the
    // server reads the real ~/.bb instead of the fixture store.
    env: { ...process.env } as Record<string, string>,
    // A fresh build was just produced; the shared cache would otherwise serve a
    // stale dist. Each run spawns its own process, which is the isolation the
    // evidence needs.
  })
  const client = new Client({ name: "bb-search-regex-determinism", version: "1.0.0" })
  const t0 = performance.now()
  try {
    await client.connect(transport)
    const response: any = await client.callTool({ name: "bb_search", arguments: { query: QUERY, regex: true } })
    const text = (response?.content ?? []).map((item: any) => item.text ?? "").join("\n")
    const parsed = parseMatchSet(text)
    return { run, ...parsed, ms: Math.round(performance.now() - t0) }
  } catch (error: any) {
    return { run, totalMatches: null, returned: null, truncated: null, truncationReason: null, matched: [], ms: Math.round(performance.now() - t0), thrown: String(error?.message ?? error) }
  } finally {
    try { await client.close() } catch {}
  }
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((value, index) => value === b[index])

// CONCURRENT, because the defect is contention: a serial loop on an idle
// machine can pass all N runs and prove nothing about the loaded case.
const results = await Promise.all(Array.from({ length: runs }, (_, index) => oneRun(index + 1)))

let failures = 0
for (const result of results) {
  const complete = result.totalMatches === EXPECTED.length
  const noneCut = result.truncated === false
  const exactSet = same(result.matched, EXPECTED)
  if (!complete || !noneCut || !exactSet || result.thrown) {
    failures++
    console.error(
      `  FAIL run ${result.run}: totalMatches=${result.totalMatches} returned=${result.returned} truncated=${result.truncated}` +
        ` reason=${result.truncationReason ?? "-"} matched=[${result.matched.join(",")}] ms=${result.ms}` +
        (result.thrown ? ` thrown=${result.thrown}` : ""),
    )
  } else {
    console.log(`  ok   run ${result.run}: totalMatches=${result.totalMatches} truncated=${result.truncated} ms=${result.ms}`)
  }
}

const summary = {
  query: QUERY,
  expected: EXPECTED,
  runs,
  failures,
  totalMatchesObserved: [...new Set(results.map((result) => result.totalMatches))],
  truncatedObserved: [...new Set(results.map((result) => result.truncated))],
  ms: results.map((result) => result.ms),
  results,
}
if (outPath) writeFileSync(outPath, JSON.stringify(summary, null, 2) + "\n")
console.log(`\nregex determinism: ${runs - failures}/${runs} runs complete and identical (query ${QUERY})`)
if (failures > 0) {
  console.error(`REGEX DETERMINISM: FAIL (${failures}/${runs} wrong answers)`)
  process.exit(1)
}
console.log("REGEX DETERMINISM: PASS")
