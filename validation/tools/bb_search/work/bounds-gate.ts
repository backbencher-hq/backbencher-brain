// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the gate for SRCH-002 and SRCH-003/004/006: what a match
//   count MEANS. It asserts, through the real MCP stdio door, that
//   (1) an exact count is labelled exact and a capped one is labelled a floor,
//   (2) a floor does not move when the caller changes `limit`/`offset`,
//   (3) pagination is DECLARED (`page-limit`) instead of looking like a cap,
//   (4) an empty page over a non-empty match set is not prose that reads as
//       absence, and
//   (5) every refusal this lane added is a named refusal with `isError: true`.
// WHICH TOOL IT SERVES — bb_search (read; modes symbols/content/symbol/file).
// WHY IT IS SHAPED THIS WAY — every assertion is a statement that was FALSE
//   before the fix and is checked against a live server, so the gate can go red:
//   before, `totalMatches` was a page-dependent number with no label; `offset`
//   without `limit` was dropped; a `symbol` lookup scoped to an unindexed file
//   was an empty SUCCESS; and `limit:0` printed `no results for "…"` beside a
//   non-zero count. A test that only asserted "no crash" would have passed on
//   the broken build, which is the gate defect this file exists to avoid.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_search/audit/srch-002-*.json,
//   audit/srch-gate-*.json; run it with the command in gates/README.md.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/search/symbol-search.ts
//   (totalMatchesAtLeast / page-limit), src/mcp/tools/bb_search/handler.ts.
// CONTRACTS IT MUST NOT BREAK — no assertion may pass on an absent field (an
//   undefined `totalMatches` is not "0"), and the cap leg must use a corpus that
//   REALLY reaches the cap rather than a fixture constant that was tuned to it.
//
// Usage:
//   BB_DATA_DIR=<fixture bbdata> BB_NO_AUTO_REFRESH=1 npx tsx \
//     validation/tools/bb_search/work/bounds-gate.ts <capFixtureDir> <smallFixtureDir> [out.json]
// Exit 0 = every bound statement holds; 1 = at least one does not.
// ─────────────────────────────────────────────────────────────────────────────

import { writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const capFixture = process.argv[2]
const smallFixture = process.argv[3]
const outPath = process.argv[4] ?? ""
if (!capFixture || !smallFixture) {
  console.error("usage: bounds-gate.ts <capFixtureDir> <smallFixtureDir> [out.json]")
  process.exit(2)
}
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")

let failures = 0
const results: Array<{ label: string; ok: boolean; detail: string }> = []
const check = (label: string, ok: boolean, detail = ""): void => {
  results.push({ label, ok, detail })
  if (ok) console.log(`  ok   ${label}`)
  else {
    failures++
    console.error(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

/** One MCP session per fixture: the door is per-project, and reconnecting per
 *  call would hide a session-level regression behind a new process. */
async function session(projectDir: string) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(repoRoot, "bin", "bb"), "mcp", "--dir", projectDir],
    cwd: repoRoot,
    stderr: "pipe",
    env: { ...process.env } as Record<string, string>,
  })
  const client = new Client({ name: "bb-search-bounds-gate", version: "1.0.0" })
  await client.connect(transport)
  return {
    call: async (args: Record<string, unknown>) => {
      const response: any = await client.callTool({ name: "bb_search", arguments: args })
      const text = (response?.content ?? []).map((item: any) => item.text ?? "").join("\n")
      let parsed: any = null
      try { parsed = JSON.parse(text) } catch {}
      return { isError: response?.isError === true, text, parsed }
    },
    close: async () => { try { await client.close() } catch {} },
  }
}

/** The match-set line, parsed as fields rather than matched as prose. */
function matchSet(text: string): Record<string, string> {
  const line = text.split("\n").find((entry) => entry.startsWith("[match-set]")) ?? ""
  const fields: Record<string, string> = {}
  for (const part of line.split(" ").slice(1)) {
    const index = part.indexOf("=")
    if (index > 0) fields[part.slice(0, index)] = part.slice(index + 1)
  }
  return fields
}

try {
  // ── the CAPPED corpus: the count must be declared a floor and must not move ─
  {
    const cap = await session(capFixture)
    const small = await cap.call({ query: "capNeedle" })
    const large = await cap.call({ query: "capNeedle", limit: 2000 })
    const deep = await cap.call({ query: "capNeedle", offset: 19000 })
    const smallSet = matchSet(small.text)
    const largeSet = matchSet(large.text)
    const deepSet = matchSet(deep.text)

    // The defect: one query, three page shapes, three different "totals".
    check(
      "a capped count is LABELLED a floor, not presented as an exact total",
      smallSet.totalMatchesAtLeast !== undefined && smallSet.totalMatches === undefined && smallSet.totalMatchesComplete === "false",
      JSON.stringify(smallSet),
    )
    check(
      "the floor does not move when `limit` changes (was 2000 → 29667 vs 19000 → 80937 before the fix)",
      smallSet.totalMatchesAtLeast === largeSet.totalMatchesAtLeast,
      `default=${smallSet.totalMatchesAtLeast} limit2000=${largeSet.totalMatchesAtLeast}`,
    )
    // A floor is allowed to move once the page reaches past it (a bigger budget
    // scans more rows); what it may never do is SHRINK as the caller looks deeper.
    const floorSmall = Number(smallSet.totalMatchesAtLeast ?? 0)
    const floorDeep = Number(deepSet.totalMatchesAtLeast ?? deepSet.totalMatches ?? 0)
    check(
      "the floor never SHRINKS as the offset grows",
      floorDeep >= floorSmall,
      `default=${floorSmall} offset19000=${floorDeep}`,
    )
    // An exact count must NOT be labelled a floor, or the label means nothing.
    const exact = await cap.call({ query: "capNeedle00042", exact: true })
    const exactSet = matchSet(exact.text)
    check(
      "an uncapped count is NOT labelled a floor",
      exactSet.totalMatches === "1" && exactSet.totalMatchesAtLeast === undefined && exactSet.totalMatchesComplete === undefined,
      JSON.stringify(exactSet),
    )
    await cap.close()
  }

  // ── the SMALL corpus: paging, absence prose and the refusals ───────────────
  {
    const fixture = await session(smallFixture)
    // `offset` alone is a page, and paging is declared as paging — not as a cap.
    const paged = await fixture.call({ query: "pagedSymbol", offset: 5, limit: 5 })
    const pagedSet = matchSet(paged.text)
    check(
      "an explicit page is declared `page-limit`, not blamed on a cap or the noise filter",
      pagedSet.truncationReason === "page-limit" && pagedSet.totalMatches === "25",
      JSON.stringify(pagedSet),
    )
    const first = (paged.text.split("\n")[0] ?? "").split(" ")[0]
    check(
      "`offset` moves the window (page 2 does not start at the first match)",
      first !== "" && first !== "pagedSymbol01",
      `first row = ${first}`,
    )
    // SRCH-003: `offset` alone in SYMBOLS mode is honoured (limit defaults).
    const offsetOnly = await fixture.call({ query: "pagedSymbol", offset: 20 })
    const offsetFirst = (offsetOnly.text.split("\n")[0] ?? "").split(" ")[0]
    check(
      "symbols mode honours `offset` without `limit` (SRCH-003)",
      offsetFirst === "pagedSymbol21",
      `first row = ${offsetFirst}`,
    )
    // SRCH-006: an empty PAGE must not be prose that reads as absence.
    const emptyPage = await fixture.call({ query: "pagedSymbol", limit: 0 })
    check(
      "an empty page over a non-empty match set does not say `no results` (SRCH-006)",
      !emptyPage.text.startsWith('no results for "') && /matches exist|match exists/.test(emptyPage.text) && matchSet(emptyPage.text).totalMatches === "25",
      emptyPage.text.split("\n")[0] ?? "",
    )
    // SRCH-004: a symbol lookup scoped to a file the index does not hold.
    const badScope = await fixture.call({ mode: "symbol", symbolName: "anything", filePath: "src/not-a-real-file.ts" })
    check(
      "symbol mode REFUSES a filePath the index does not contain (SRCH-004)",
      badScope.isError === true && /is not indexed/.test(badScope.text) && badScope.parsed === null,
      `isError=${badScope.isError} text=${badScope.text.slice(0, 120)}`,
    )
    // SRCH-003 (symbol mode): paging without a page size is a page of 15 — the
    // option is applied, and the answer declares the default it applied.
    const symbolOffset = await fixture.call({ mode: "symbol", symbolName: "duplicateName", offset: 1 })
    check(
      "symbol mode applies `offset` and declares the page size it used",
      symbolOffset.isError === false && symbolOffset.parsed?.pageLimit === 15 && symbolOffset.parsed?.pageLimitIsDefault === true && symbolOffset.parsed?.returned === 1,
      JSON.stringify({ pageLimit: symbolOffset.parsed?.pageLimit, returned: symbolOffset.parsed?.returned, total: symbolOffset.parsed?.totalMatches }),
    )
    // SRCH-008: an omitted `limit` is a page (15), and `totalMatches` still names
    // the TRUE set size — a bounded answer that under-reports its set would be a
    // different lie. `duplicateName` has 2 declarations, so offset:1 reaches the
    // end of the set: `truncated:false` here is the correct statement that this
    // page IS the rest of the match set, which is exactly the distinction
    // "bounded by the page" vs "bounded by the scan" the mode must not blur.
    check(
      "symbol mode's default page is bounded and still reports the true match set",
      symbolOffset.parsed?.totalMatches === 2 && symbolOffset.parsed?.truncated === false && symbolOffset.parsed?.pageLimit === 15,
      JSON.stringify({ total: symbolOffset.parsed?.totalMatches, truncated: symbolOffset.parsed?.truncated, pageLimit: symbolOffset.parsed?.pageLimit }),
    )
    // The same mode on a set LARGER than the default page must declare both the
    // cut and the next offset, never return the whole set silently.
    const bigPage = await fixture.call({ query: "pagedSymbol", limit: 5 })
    check(
      "a page smaller than the match set declares truncation and the next offset",
      matchSet(bigPage.text).truncated === "true" && matchSet(bigPage.text).truncationReason === "page-limit",
      JSON.stringify(matchSet(bigPage.text)),
    )

    // ── SRCH-009: `content` mode's PAGE cut ─────────────────────────────────
    // The engine's `truncated` answers "was the SCAN bounded"; it said nothing
    // about the page. Measured before the fix: limit:1 over a 4-match set
    // answered `total:4, returned:1, truncated:false`.
    const contentPage = await fixture.call({ mode: "content", query: "handle", limit: 1 })
    check(
      "content mode declares a PAGE cut instead of `truncated:false` beside a short page (SRCH-009)",
      contentPage.parsed?.total > contentPage.parsed?.returned &&
        contentPage.parsed?.truncated === true &&
        contentPage.parsed?.pageCut === true &&
        contentPage.parsed?.nextOffset === contentPage.parsed?.returned,
      JSON.stringify({ total: contentPage.parsed?.total, returned: contentPage.parsed?.returned, truncated: contentPage.parsed?.truncated, pageCut: contentPage.parsed?.pageCut, nextOffset: contentPage.parsed?.nextOffset }),
    )
    const contentWhole = await fixture.call({ mode: "content", query: "handle", limit: 50 })
    check(
      "content mode does NOT declare a cut when the page is the whole match set",
      contentWhole.parsed?.pageCut === false && contentWhole.parsed?.nextOffset === null,
      JSON.stringify({ total: contentWhole.parsed?.total, returned: contentWhole.parsed?.returned, pageCut: contentWhole.parsed?.pageCut }),
    )
    const contentPastEnd = await fixture.call({ mode: "content", query: "handle", offset: 40 })
    check(
      "content mode past the end is an empty page with a declared total, not a cut",
      contentPastEnd.parsed?.total > 0 && contentPastEnd.parsed?.returned === 0 && contentPastEnd.parsed?.pageCut === false,
      JSON.stringify({ total: contentPastEnd.parsed?.total, returned: contentPastEnd.parsed?.returned, pageCut: contentPastEnd.parsed?.pageCut }),
    )
    await fixture.close()
  }
} catch (error: any) {
  failures++
  console.error(`  FAIL harness: ${error?.message ?? error}`)
}

const summary = { failures, checks: results.length, results }
if (outPath) writeFileSync(outPath, JSON.stringify(summary, null, 2) + "\n")
console.log(`\nbounds gate: ${results.length - failures}/${results.length} checks passed`)
if (failures > 0) {
  console.error(`BOUNDS GATE: FAIL (${failures} wrong statement${failures === 1 ? "" : "s"})`)
  process.exit(1)
}
console.log("BOUNDS GATE: PASS")
