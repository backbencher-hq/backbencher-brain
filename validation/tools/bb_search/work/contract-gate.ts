// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the gate for SRCH-011, SRCH-012 and SRCH-013: the three
//   mode contracts that a second sweep found violated through the real MCP
//   stdio door.
// WHICH TOOL IT SERVES — bb_search (read; modes symbols/content/symbol/file).
// WHY IT IS SHAPED THIS WAY — each assertion is a statement that was FALSE on
//   the tree before its fix, and each is read from the tool's OWN declaration
//   (the `[match-set]` line, or the JSON envelope) rather than from a fixture
//   constant that was tuned to pass:
//
//   SRCH-011  `content` mode must count over the DOCUMENTED four-field rule
//             (name, qualified name, docstring, stored body). Before the fix the
//             engine skipped the four-field needle whenever a name phase had
//             matched, so `content{"query":"ArpSpoofer"}` answered `total:1`
//             with `truncated:false` over a 30-row match set.
//   SRCH-012  a regex answer cut by the SCAN CAP must label its count a FLOOR.
//             Before the fix a capped scan published `totalMatches=0` for a
//             symbol that exists and `totalMatches=20000` for `.*`, with no
//             `totalMatchesAtLeast` / `totalMatchesComplete=false` marker.
//   SRCH-013  `caseSensitive:true` must change the match SET. Before the fix it
//             changed nothing on the prefix/substring phases, because SQLite's
//             `LIKE` is ASCII-case-insensitive and `COLLATE BINARY` on the left
//             operand does not alter that (measured: 19 rows for `arpspoofer`
//             either way, where the byte-exact set is 0).
//
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_search/audit/sweep2-*.json.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/search/symbol-search.ts
//   (caseSensitive phases), src/intelligence/search/content-search.ts (four-field
//   phase), src/intelligence/search/regex-search.ts (scan-cap floor).
// CONTRACTS IT MUST NOT BREAK — no assertion may pass on an ABSENT field (an
//   undefined `total` is not a zero), and every expectation that is a COUNT is
//   taken from an INDEPENDENT SQL oracle over the same index, never from the
//   tool's own previous answer.
//
// Usage:
//   BB_DATA_DIR=<fixture bbdata> BB_NO_AUTO_REFRESH=1 npx tsx \
//     validation/tools/bb_search/work/contract-gate.ts <fixtureDir> [out.json] \
//       [giantFixtureDir] [giantBBDataDir]
//
// The giant corpus is required to exercise SRCH-011: a small fixture takes the
// classic path, where the defect never lived, so an assertion there passes on a
// planted mutant (measured: 8/8 green with SRCH-011 reverted).
// Exit 0 = every contract holds; 1 = at least one does not; 2 = bad usage.
// ─────────────────────────────────────────────────────────────────────────────

import { writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const fixture = process.argv[2]
const outPath = process.argv[3] ?? ""
// Optional SECOND corpus. The bounded (giant) content path only runs for a
// project larger than GIANT_CORPUS_OFFSET, so the SRCH-011 leg needs a real one.
const giantFixture = process.argv[4] ?? ""
const giantDataDir = process.argv[5] ?? process.env.BB_DATA_DIR ?? ""
if (!fixture) {
  console.error("usage: contract-gate.ts <fixtureDir> [out.json] [giantFixtureDir]")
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
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(repoRoot, "bin", "bb"), "mcp", "--dir", fixture],
    cwd: repoRoot,
    stderr: "pipe",
    env: { ...process.env } as Record<string, string>,
  })
  const client = new Client({ name: "bb-search-contract-gate", version: "1.0.0" })
  await client.connect(transport)
  const call = async (args: Record<string, unknown>) => {
    const response: any = await client.callTool({ name: "bb_search", arguments: args })
    const text = (response?.content ?? []).map((item: any) => item.text ?? "").join("\n")
    let parsed: any = null
    try { parsed = JSON.parse(text) } catch {}
    return { isError: response?.isError === true, text, parsed }
  }

  // ── SRCH-013: caseSensitive must change the match SET ─────────────────────
  // `handleRequest` is declared EXACTLY ONCE and in mixed case, so a
  // case-sensitive search for a lower-case spelling must find nothing while the
  // case-insensitive one finds it: a single row makes the direction unambiguous.
  {
    const ci = await call({ query: "handlerequest", caseSensitive: false })
    const cs = await call({ query: "handlerequest", caseSensitive: true })
    const ciSet = matchSet(ci.text)
    const csSet = matchSet(cs.text)
    check(
      "SRCH-013: caseSensitive:false finds a mixed-case name spelled in lower case",
      Number(ciSet.totalMatches ?? -1) >= 1,
      JSON.stringify(ciSet),
    )
    check(
      "SRCH-013: caseSensitive:true does NOT return the case-insensitive set",
      csSet.totalMatches === "0",
      `case-insensitive=${ciSet.totalMatches} case-sensitive=${csSet.totalMatches}`,
    )
    // The mirror direction: the EXACT spelling must still be found case-sensitively,
    // or the fix would have traded one silent miss for another.
    const exactCs = await call({ query: "handleRequest", caseSensitive: true })
    check(
      "SRCH-013: caseSensitive:true still finds the exact byte-exact name",
      Number(matchSet(exactCs.text).totalMatches ?? 0) >= 1,
      JSON.stringify(matchSet(exactCs.text)),
    )
    // A PREFIX-only difference: `handle` prefixes both names, so a case-sensitive
    // prefix search must keep them and a lower-case prefix must not.
    const prefixCs = await call({ query: "handleR", caseSensitive: true, limit: 100 })
    const prefixCi = await call({ query: "handler", caseSensitive: true, limit: 100 })
    check(
      "SRCH-013: the case-sensitive PREFIX phase is byte-exact too (not only the substring phase)",
      Number(matchSet(prefixCs.text).totalMatches ?? 0) >= 1 && matchSet(prefixCi.text).totalMatches === "0",
      `handleR=${matchSet(prefixCs.text).totalMatches} handler=${matchSet(prefixCi.text).totalMatches}`,
    )
  }

  // ── SRCH-010: the miss pointer, BOTH DIRECTIONS ───────────────────────────
  // The pointer is a guidance sentence appended ONLY to a genuine zero-result.
  // No gate covered it before this sweep, which is why the campaign recorded it
  // as VERIFIED on the strength of one manual call. Both failure directions are
  // asserted here because they are opposite defects: a pointer that never fires
  // is a missing help, and a pointer that fires on success is the "forced"
  // failure the owner's second law names.
  {
    const miss = await call({ query: "ZZNoSuchSymbolZZ" })
    const hit = await call({ query: "handleRequest", limit: 3 })
    const missSet = matchSet(miss.text)
    check(
      "SRCH-010: a genuine zero-result carries the text-search pointer",
      missSet.totalMatches === "0" && /rg -n/.test(miss.text) && /bb index --changed/.test(miss.text),
      JSON.stringify({ total: missSet.totalMatches, hasPointer: /rg -n/.test(miss.text) }),
    )
    // The advice must be ACTUALLY RUNNABLE, not merely plausible: the pointer
    // quotes the query, so a query that is not a valid shell token would send
    // the reader into a quoting error. JSON.stringify quoting is the contract.
    check(
      "SRCH-010: the pointer quotes the query as a runnable, shell-safe token",
      miss.text.includes(JSON.stringify("ZZNoSuchSymbolZZ")),
      miss.text.split("\n").find((line) => line.includes("rg -n")) ?? "",
    )
    check(
      "SRCH-010: the pointer does NOT fire on a successful answer",
      Number(matchSet(hit.text).totalMatches ?? 0) > 0 && !/rg -n/.test(hit.text),
      JSON.stringify(matchSet(hit.text)),
    )
    // An empty PAGE over a non-empty set is not a miss either — it must not be
    // given the pointer, because the caller's next move is paging, not grep.
    const emptyPage = await call({ query: "handleRequest", limit: 0 })
    check(
      "SRCH-010: an empty PAGE over a non-empty match set does not get the miss pointer",
      Number(matchSet(emptyPage.text).totalMatches ?? 0) > 0 && !/rg -n/.test(emptyPage.text),
      JSON.stringify(matchSet(emptyPage.text)),
    )
  }

  // ── SRCH-011: content must cover the four documented fields ───────────────
  // `bodyOnlyNeedle` appears in NO symbol name — only inside `bodyOnlyHost`'s
  // body. The documented rule matches the body, so the answer must include the
  // host. Before the fix a name match elsewhere in the same query shadowed the
  // body scan entirely.
  {
    const bodyOnly = await call({ mode: "content", query: "bodyOnlyNeedle", limit: 50 })
    const bodySet = bodyOnly.parsed
    check(
      "SRCH-011: a needle that appears ONLY in a symbol body is reachable, and its host is returned",
      bodySet?.total >= 1 &&
        (bodySet?.results ?? []).some((row: any) => String(row.symbolName ?? "").includes("bodyOnly")),
      JSON.stringify({ total: bodySet?.total, returned: bodySet?.returned, first: (bodySet?.results ?? [])[0]?.symbolName }),
    )
    // The SHADOWING case, and the one that makes this gate able to fail:
    // `shadowTargetEntry` matches by NAME (its name contains the token), while
    // `bodyCarrier`'s name does not — only its body does. Before the fix a name
    // match short-circuited the four-field phase, so `bodyCarrier` was
    // unreachable and the answer still claimed a complete count. The fixture
    // therefore asserts BOTH rows, which is a statement the pre-fix tree cannot
    // satisfy: an assertion that only checked "total >= 1" passed on the mutant
    // (measured: 8/8 green with SRCH-011 reverted), which is the vacuity trap
    // this gate exists to avoid.
    const shadow = await call({ mode: "content", query: "shadowTarget", limit: 50 })
    const shadowSet = shadow.parsed
    const shadowNames = (shadowSet?.results ?? []).map((row: any) => String(row.symbolName ?? ""))
    check(
      "SRCH-011: a name match does NOT shadow the body phase (both the name and body-only rows are returned)",
      shadowNames.includes("shadowTargetEntry") && shadowNames.includes("bodyCarrier") && shadowSet?.total === 2,
      JSON.stringify({ total: shadowSet?.total, names: shadowNames }),
    )
    // The count must be COMPLETE and exact for this fixture, not a floor.
    check(
      "SRCH-011: the four-field content count is declared complete",
      shadowSet?.truncated === false && shadowSet?.pageCut === false && typeof shadowSet?.total === "number",
      JSON.stringify({ total: shadowSet?.total, truncated: shadowSet?.truncated, pageCut: shadowSet?.pageCut }),
    )
  }

  // ── SRCH-012: a capped regex scan must label its count a FLOOR ────────────
  // `.*` matches every symbol name, and this fixture is larger than the regex
  // scan cap would need to be for the label to matter — the CAP SENTENCE is what
  // is asserted, not a particular count, because the cap's value is a constant
  // the gate must not duplicate.
  {
    const all = await call({ query: ".*", regex: true, limit: 5 })
    const allSet = matchSet(all.text)
    const capped = allSet.truncationReason?.includes("scan-cap") === true
    check(
      "SRCH-012: a scan-cap answer labels its count a FLOOR (totalMatchesAtLeast), never a plain total",
      capped
        ? allSet.totalMatchesAtLeast !== undefined && allSet.totalMatches === undefined && allSet.totalMatchesComplete === "false"
        : allSet.totalMatches !== undefined && allSet.totalMatchesAtLeast === undefined,
      JSON.stringify(allSet),
    )
    // The dangerous direction: a genuine miss and a match the cap never reached
    // must NOT look the same. When the scan was cut, the absence prose must not
    // claim "no results" on its own — the cut sentence has to ride along.
    if (capped) {
      const missLike = await call({ query: "^ZZNoSuchSymbolZZ$", regex: true })
      const missSet = matchSet(missLike.text)
      check(
        "SRCH-012: a capped scan's answer is labelled, so a miss it never reached cannot read as absence",
        missSet.truncationReason?.includes("scan-cap") === true &&
          /scan was cut short|TRUNCATED/.test(missLike.text) &&
          missSet.totalMatchesAtLeast !== undefined,
        JSON.stringify(missSet),
      )
    }
  }

  await client.close()
} catch (error: any) {
  failures++
  console.error(`  FAIL harness: ${error?.message ?? error}`)
}

// ── SRCH-011 on the GIANT (bounded) path, when a second corpus is supplied ───
//
// The bounded path is the ONLY one where the pre-fix bug lived: a name match
// short-circuited the four-field needle phase. A small fixture takes the classic
// path and therefore CANNOT fail this check — the leg is proved only against a
// corpus larger than GIANT_CORPUS_OFFSET (25,000 symbols). The expected counts
// are INDEPENDENT SQL oracle values over the same index (`oracle-shadow.ts`),
// not the tool's own previous answer.
if (giantFixture) {
  let giant: Client | null = null
  try {
    // The giant corpus has its OWN index dir (BB_DATA_DIR is per-index, not per
    // process), so the session env is overridden rather than inherited — the
    // small fixture's data dir does not contain bettercap's project.
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(repoRoot, "bin", "bb"), "mcp", "--dir", giantFixture],
      cwd: repoRoot,
      stderr: "pipe",
      env: { ...process.env, BB_DATA_DIR: giantDataDir } as Record<string, string>,
    })
    giant = new Client({ name: "bb-search-contract-gate-giant", version: "1.0.0" })
    await giant.connect(transport)
    const call = async (args: Record<string, unknown>) => {
      const response: any = await giant!.callTool({ name: "bb_search", arguments: args })
      const text = (response?.content ?? []).map((item: any) => item.text ?? "").join("\n")
      let parsed: any = null
      try { parsed = JSON.parse(text) } catch {}
      return { isError: response?.isError === true, text, parsed }
    }
    // `grabber` — 6 rows match by NAME, 8 by the documented four-field rule.
    const measured = await call({ mode: "content", query: "grabber", limit: 100 })
    const set = measured.parsed
    check(
      "SRCH-011 (giant/bounded path): the four-field count is complete, and the two body-only rows are in it",
      set?.total === 8 && set?.returned === 8 && set?.truncated === false,
      JSON.stringify({ expected: 8, total: set?.total, returned: set?.returned, truncationReason: set?.truncationReason }),
    )
    // SRCH-012 lives HERE: the regex scan cap (20,000 rows) only fires on a
    // corpus larger than itself. On the small fixture `.*` never reaches it, so
    // the assertion there degenerates to "an uncapped answer carries no floor" —
    // which passed on a planted mutant (measured: 10/10 green with the floor
    // label removed). Both directions are asserted on this corpus.
    const star = await call({ query: ".*", regex: true, limit: 5 })
    const starSet = matchSet(star.text)
    check(
      "SRCH-012 (giant path): a scan-cap answer labels its count a FLOOR, never a plain total",
      starSet.truncationReason === "scan-cap" &&
        starSet.totalMatchesAtLeast !== undefined &&
        starSet.totalMatches === undefined &&
        starSet.totalMatchesComplete === "false",
      JSON.stringify(starSet),
    )
    // The dangerous direction: a symbol the cap never reached must not read as a
    // genuine miss. `^AppRoutingModule$` exists at modules/ui/ui/main.js:87 and
    // sorts past the 20,000-row slice, so a pre-fix answer said "no results"
    // with no marker at all.
    const beyond = await call({ query: "^AppRoutingModule$", regex: true })
    const beyondSet = matchSet(beyond.text)
    check(
      "SRCH-012 (giant path): a match the cap never reached is not reported as an unqualified miss",
      /scan was cut short/.test(beyond.text) && beyondSet.totalMatchesAtLeast !== undefined,
      JSON.stringify({ set: beyondSet, firstLine: beyond.text.split("\n")[0] }),
    )
    const names = (set?.results ?? []).map((row: any) => String(row.symbolName ?? ""))
    check(
      "SRCH-011 (giant/bounded path): rows reachable ONLY through a body match are returned",
      names.includes("dnsGrabber") && names.some((n: string) => n.toLowerCase().includes("grabber")),
      JSON.stringify(names),
    )
  } catch (error: any) {
    failures++
    console.error(`  FAIL giant leg: ${error?.message ?? error}`)
  } finally {
    try { await giant?.close() } catch {}
  }
}

const summary = { failures, checks: results.length, results }
if (outPath) writeFileSync(outPath, JSON.stringify(summary, null, 2) + "\n")
console.log(`\ncontract gate: ${results.length - failures}/${results.length} checks passed`)
if (failures > 0) {
  console.error(`CONTRACT GATE: FAIL (${failures} wrong statement${failures === 1 ? "" : "s"})`)
  process.exit(1)
}
console.log("CONTRACT GATE: PASS")
