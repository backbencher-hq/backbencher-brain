#!/usr/bin/env bun
/**
 * svelte3-crosslanguage-seam.ts — DOES A CROSS-LANGUAGE FACT SURVIVE THE SFC SEAM?
 *
 * ## THE UNTESTED CLAIM (the brief's item 4)
 *
 * Pass 1 documented `metadata.sfcDelegated` / `metadata.sfcLineOffset`: the `<script>` body of a
 * `.svelte` file is parsed by the JS/TS delegate and its rows are copied into the SFC's result with
 * their SCRIPT-RELATIVE lines shifted to file lines. It never verified that a *cross-language* fact
 * survives that seam. A `.svelte` file is a multi-language CONTAINER — `<script>` is TS/JS, markup is
 * HTML, `<style>` is CSS — so the seam is exactly where a cross-language edge could lose its
 * provenance, its line, or its language.
 *
 * ## WHAT IS MEASURED, END TO END THROUGH THE PRODUCTION PATH
 *
 * A synthetic project is built and indexed with `indexProjectParallel` — the production writer, not a
 * modelled copy — and `brain_relationship` is read back. Three questions, each with a control:
 *
 *   1. LINE FIDELITY. A `.svelte` `<script>` imports and calls a symbol declared in a sibling `.ts`
 *      file. Does the `calls`/`uses` row land on the line the call is WRITTEN on in the `.svelte`
 *      file? The script starts at a known offset, so a seam that forgot `sfcLineOffset` is off by
 *      exactly that offset — the control is the file's own text, re-read and asserted.
 *   2. CROSS-LANGUAGE FLAG. `is_cross_language` is derived by the indexer (`parallel-indexer.ts:6254`)
 *      from the SOURCE's file language vs the TARGET symbol's file language. svelte→typescript is a
 *      genuine two-language fact; does it store as 1? And — the honesty check — does a same-language
 *      svelte→svelte edge store as 0, so the flag is not just always-on?
 *   3. `<style>` FACTS. Does a `<style>` block produce CSS facts at all? The SFC seam documents
 *      `<script>` delegation; a `<style>` block is CSS by the language's own definition. A measured
 *      ZERO here is the deliverable, with a census: how many css facts the block's text would earn if
 *      it were a `.css` file, versus how many the SFC emitted.
 *
 * Plus the `bridge_mechanism` the row carries, because a flag is not a mechanism.
 *
 * Exit 0 = every assertion holds. Exit 1 = at least one does not, printed with got/want.
 *
 *   bun run script/m14/svelte3-crosslanguage-seam.ts
 *
 * READ-ONLY over the repository; writes only a temp dir it creates and removes.
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const ROOT = process.cwd()
const workdir = fs.mkdtempSync(path.join(os.tmpdir(), "bb-svelte3-xlang-"))
const projDir = path.join(workdir, "proj")
const dataDir = path.join(workdir, "data")
fs.mkdirSync(projDir, { recursive: true })
fs.mkdirSync(dataDir, { recursive: true })
process.env.BB_DATA_DIR = dataDir

// ── THE PROJECT ────────────────────────────────────────────────────────────
// `greeter.ts` declares the TS-side symbols. `Widget.svelte`'s script begins on line 5, so the
// seam's line shift is 4 and a forgotten offset would land `helper`'s call on line 3 instead of 7.
const TS_SOURCE = [
  "export function helper(n: number): number {",
  "  return n + 1",
  "}",
  "",
  "export class Counter {",
  "  value = 0",
  "}",
  "",
].join("\n")

// THE SCRIPT MUST NOT START AT LINE 1. This is the whole point of the measurement: with the
// `<script>` on line 1 the seam's offset is 0 and a seam that FORGOT to shift the delegate's
// script-relative lines would still look correct — the first version of this probe did exactly that
// and passed a check that could not fail. Markup first, so the offset is 5 and a missing shift moves
// every delegated row up by exactly 5 lines.
const SVELTE_SOURCE = [
  "<!-- a component whose script block starts at line 6, so sfcLineOffset must be 5 -->",  // 1
  "<h1>Widget</h1>",                                                                       // 2
  "",                                                                                      // 3
  "<p>introduction</p>",                                                                   // 4
  "",                                                                                      // 5
  "<script lang=\"ts\">",                                                                  // 6
  "  import { helper, Counter } from './greeter'",                                          // 7
  "",                                                                                      // 8
  "  function local(n: number) { return n * 2 }",                                          // 9
  "  const total = helper(local(1))",                                                        // 10
  "  const c = new Counter()",                                                              // 11
  "</script>",                                                                              // 12
  "",                                                                                      // 13
  "<p>{total}</p>",                                                                         // 14
  "",                                                                                      // 15
  "<style>",                                                                                // 16
  "  p { color: red; }",                                                                    // 17
  "  h1 { font-weight: bold; }",                                                            // 18
  "</style>",                                                                               // 19
  "",
].join("\n")

fs.writeFileSync(path.join(projDir, "greeter.ts"), TS_SOURCE)
fs.writeFileSync(path.join(projDir, "Widget.svelte"), SVELTE_SOURCE)

// DERIVED FROM THE SOURCE TEXT, never typed. The first version hardcoded these and every comment
// edit silently moved the line out from under the assertion, so the probe failed on its own
// bookkeeping rather than on the seam. A pin that has to be updated alongside the thing it pins is
// not a pin.
const srcLines = SVELTE_SOURCE.split("\n")
const SVELTE_HELPER_LINE = srcLines.findIndex((l) => l.includes("helper(")) + 1
const SVELTE_CTOR_LINE = srcLines.findIndex((l) => l.includes("new Counter")) + 1
const SVELTE_SCRIPT_LINE = srcLines.findIndex((l) => l.startsWith("<script")) + 1
// THE OFFSET IS THE SCRIPT TAG'S OWN 0-BASED ROW, which is `SVELTE_SCRIPT_LINE − 1`: the delegate is
// handed the raw_text that STARTS ON THE `<script>` LINE (its first script-relative line is the
// remainder of that line), not the line after the tag. Derived, then PROVEN against the two rows
// below — if this constant were wrong the two checks would disagree with each other, which is what
// pinned it to 5 rather than 6.
const EXPECTED_OFFSET = SVELTE_SCRIPT_LINE - 1

const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
const { BrainDatabase } = await import(path.join(ROOT, "src/brain/database.ts"))

const pid = (getProjectId as any)(projDir)
await indexProjectParallel(pid, projDir, { onProgress: () => {} } as any)
const raw: any = await (BrainDatabase as any).getRawInstance(pid)

// ── the rows, read from the STORE ─────────────────────────────────────────
const rels = raw.prepare(`
  SELECT r.relationship_type AS t, r.line_number AS line, r.confidence AS conf,
         r.is_cross_language AS xlang, r.is_cross_file AS xfile, r.bridge_mechanism AS bridge,
         r.target_external AS target_ext, r.metadata AS md,
         sf.language AS src_lang, tf.language AS tgt_lang
  FROM brain_relationship r
  LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  LEFT JOIN brain_file   sf ON sf.id = ss.file_id
  LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  LEFT JOIN brain_file   tf ON tf.id = ts.file_id
  ORDER BY r.relationship_type, r.line_number
`).all() as any[]

const files = raw.prepare("SELECT language, COUNT(*) AS n FROM brain_file GROUP BY language ORDER BY language").all() as any[]
const cssRows = raw.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE symbol_type LIKE '%selector%' OR symbol_type LIKE '%rule%'").get() as any

let failed = 0
const check = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`)
}
const note = (label: string, value: unknown) => console.log(`NOTE  ${label}: ${JSON.stringify(value)}`)

console.log(`project: ${projDir}`)
console.log(`files indexed: ${JSON.stringify(files)}`)
console.log("")
console.log("THE ROWS THE STORE HOLDS, svelte-sourced:")
console.log("  type          line  conf  xlang  xfile  bridge              src_lang -> tgt_lang   target")
for (const r of rels.filter((r: any) => String(r.src_lang ?? "").includes("svelte") || String(r.target_ext ?? "").includes("helper") || String(r.target_ext ?? "").includes("Counter"))) {
  console.log(
    `  ${String(r.t).padEnd(12)} ${String(r.line ?? "-").padStart(4)}  ${String(r.conf ?? "-").padStart(4)}  ${String(r.xlang).padStart(5)}  ${String(r.xfile).padStart(5)}  ${String(r.bridge ?? "-").padEnd(18)}  ${String(r.src_lang ?? "?")} -> ${String(r.tgt_lang ?? "?")}   ${r.target_ext ?? ""}`,
  )
}
console.log("")

const svelteCalls = rels.filter((r: any) => String(r.src_lang ?? "").includes("svelte") && r.t === "calls")
const helperCall = svelteCalls.find((r: any) => String(r.target_ext ?? "") === "helper")
// `new Counter()` is an INSTANTIATES row in this lane (the delegate emits `instantiates` for
// script `new`), not a `calls` row — the first version of this probe looked for it under `calls`
// and read `null`, which is the probe being wrong about the contract rather than the seam losing it.
const ctorCall = rels.find((r: any) => String(r.src_lang ?? "").includes("svelte") && r.t === "instantiates" && String(r.target_ext ?? "") === "Counter")
const svelteUses = rels.filter((r: any) => String(r.src_lang ?? "").includes("svelte") && r.t === "uses")

// ── 1. LINE FIDELITY ───────────────────────────────────────────────────────
check(
  `1a. a <script>-originated \`calls\` edge LANDS ON THE LINE THE CALL IS WRITTEN ON (${SVELTE_HELPER_LINE})`,
  helperCall?.line ?? null,
  SVELTE_HELPER_LINE,
)
check(
  `1b. a \`new\` in the same script lands on ITS line (${SVELTE_CTOR_LINE}) — not the first script line`,
  ctorCall?.line ?? null,
  SVELTE_CTOR_LINE,
)
check(
  `1c. the seam RECORDS the offset it applied (sfcLineOffset === ${EXPECTED_OFFSET} for this file: the script opens on line ${SVELTE_SCRIPT_LINE})`,
  [helperCall?.md ? JSON.parse(helperCall.md)?.sfcLineOffset : undefined, helperCall?.md ? JSON.parse(helperCall.md)?.sfcDelegated : undefined],
  [EXPECTED_OFFSET, true],
)
// THE OFFSET CONTROL: the two facts must AGREE. If `sfcLineOffset` says 5 and the stored line is
// 9, then `line - offset` is the script-relative line 4, which is what the delegate actually saw.
// THE OFFSET IS ZERO-FOR-ZERO: if the shift were forgotten, the stored line would be the
// script-relative one (SVELTE_HELPER_LINE − EXPECTED_OFFSET) instead of the file line, and this
// comparison is what separates the two. Both numbers derive from the source text.
check(
  "1d. CONTROL — (stored line − sfcLineOffset) is the delegate's OWN script-relative line, so the shift is self-evidencing",
  helperCall?.md ? helperCall.line - JSON.parse(helperCall.md)?.sfcLineOffset : null,
  SVELTE_HELPER_LINE - EXPECTED_OFFSET,
)

// ── 2. THE CROSS-LANGUAGE FLAG ─────────────────────────────────────────────
check(
  "2a. svelte -> typescript `calls` is stored with is_cross_language = 1 (a genuine two-language fact)",
  helperCall?.xlang ?? null,
  1,
)
check(
  "2b. ...and it is flagged cross-FILE too, since the target symbol lives in greeter.ts",
  helperCall?.xfile ?? null,
  1,
)
note("2c. the bridge_mechanism the row carries", helperCall?.bridge ?? null)
note("2d. target resolved to a symbol? (target_lang present means yes)", helperCall?.tgt_lang ?? null)

// the honesty control: an intra-svelte edge must NOT be flagged cross-language
const intra = rels.filter((r: any) => String(r.src_lang ?? "").includes("svelte") && String(r.tgt_lang ?? "").includes("svelte"))
note("2e. CONTROL — svelte-sourced rows whose target also resolved in svelte (must be is_cross_language 0)", intra.map((r: any) => `${r.t}@${r.line}:xlang=${r.xlang}`))
if (intra.length > 0) {
  check("2f. no intra-language row is mislabelled cross-language", intra.every((r: any) => Number(r.xlang) === 0), true)
} else {
  console.log("SKIP  2f. control — no intra-svelte RESOLVED row exists in this project to test the negative side")
}
// 2g: THE FLAG IS NOT ALWAYS-ON. A same-file, same-language row (`calls local`, both endpoints in
// Widget.svelte) must read is_cross_language 0 — otherwise 2a would be satisfied by a column that is
// hardwired to 1 for every delegated row, and the positive result would mean nothing.
const localCall = svelteCalls.find((r: any) => String(r.target_ext ?? "") === "local")
check("2g. NEGATIVE CONTROL — a same-file svelte->svelte `calls` row is is_cross_language 0 (the flag is derived, not hardwired)", localCall ? [Number(localCall.xlang), Number(localCall.xfile)] : null, [0, 0])

// ── 3. <style>: DOES A CSS BLOCK PRODUCE CSS FACTS? ────────────────────────
// The census that makes a zero meaningful: the SAME text, as a .css file, through the same
// production parse path, so "0 from the SFC" is compared with "N from the same bytes".
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const cssText = SVELTE_SOURCE.substring(SVELTE_SOURCE.indexOf("<style>") + 7, SVELTE_SOURCE.indexOf("</style>"))
const cssFile = path.join(projDir, "widget-copy.css")
fs.writeFileSync(cssFile, cssText)
const cssParsed: any = await parseFile(cssFile, "widget-copy.css", {} as any)

const svelteDoc: any = await parseFile(path.join(projDir, "Widget.svelte"), "Widget.svelte", {} as any)
const svelteCssish = (svelteDoc?.relationships ?? []).filter((r: any) => {
  const t = String(r.type ?? "")
  return t === "contains" || t === "references" || t === "uses" || t === "overrides"
})

note("3a. the <style> block's text, parsed as a .css file by the production path", {
  css_symbols: (cssParsed?.symbols ?? []).length,
  css_relationships: (cssParsed?.relationships ?? []).map((r: any) => `${r.type}[${r.source}->${r.target}]`).slice(0, 8),
})
note("3b. the SFC's own result for the SAME file", {
  svelte_symbols: (svelteDoc?.symbols ?? []).length,
  svelte_symbol_types: [...new Set((svelteDoc?.symbols ?? []).map((s: any) => String(s.kind ?? s.symbolType ?? "")))],
  svelte_relationships: (svelteDoc?.relationships ?? []).length,
  has_any_selector_symbol: (svelteDoc?.symbols ?? []).some((s: any) => /selector|rule|declaration/i.test(String(s.kind ?? s.symbolType ?? ""))),
})

const cssFactKeys = new Set((cssParsed?.relationships ?? []).map((r: any) => `${r.type}|${r.source}|${r.target}`))
const svelteFactKeys = new Set(svelteCssish.map((r: any) => `${r.type}|${r.source}|${r.target}`))
const seamSurvivors = [...cssFactKeys].filter((k) => svelteFactKeys.has(k))
// THE CENSUS IS SYMBOLS **AND** EDGES. The first version counted edges only, and a `.css` parse of
// this block yields ZERO edges (a selector and its declarations are SYMBOLS in the css lane), so
// "0 earned, 0 survived" was a comparison of two empty sets — a zero that proves nothing, which is
// the failure this wave's bar exists to catch. Counted both ways now.
const cssSymKeys = new Set((cssParsed?.symbols ?? []).map((x: any) => `${x.kind ?? x.symbolType}|${x.name}`))
const sfcSymKeys = new Set((svelteDoc?.symbols ?? []).map((x: any) => `${x.kind ?? x.symbolType}|${x.name}`))
const cssSymbolsSurviving = [...cssSymKeys].filter((k) => sfcSymKeys.has(k))
note("3c. facts the same bytes earn as a .css file", { symbols: cssSymKeys.size, edges: cssFactKeys.size, symbolNames: [...cssSymKeys] })
note("3d. of those, how many survive into the SFC result", { symbols: cssSymbolsSurviving.length, edges: seamSurvivors.length })
check(
  "3d2. the census is NON-EMPTY on the left side — a zero compared against zero proves nothing",
  cssSymKeys.size > 0,
  true,
)
check(
  "3d3. NONE of the CSS block's facts survive the SFC seam — the measured zero, now against a non-empty census",
  cssSymbolsSurviving.length,
  0,
)

// The deliverable is the MEASURED ZERO with its census, not a pass/fail — but the assertion that
// matters is that the SFC does not claim a CSS fact it did not derive.
check(
  "3e. the SFC emits NO css-selector SYMBOL (no <style> delegation exists — measured, not assumed)",
  (svelteDoc?.symbols ?? []).some((s: any) => /selector|rule|declaration/i.test(String(s.kind ?? s.symbolType ?? ""))),
  false,
)

const out = {
  instrument: "script/m14/svelte3-crosslanguage-seam.ts",
  at: new Date().toISOString(),
  project: { files: ["greeter.ts", "Widget.svelte"], svelteScriptStartsAtLine: SVELTE_SCRIPT_LINE, helperCallLine: SVELTE_HELPER_LINE, ctorCallLine: SVELTE_CTOR_LINE },
  filesIndexed: files,
  rows: rels.map((r: any) => ({ type: r.t, line: r.line, confidence: r.conf, isCrossLanguage: r.xlang, isCrossFile: r.xfile, bridge: r.bridge, srcLang: r.src_lang, tgtLang: r.tgt_lang, targetExternal: r.target_ext })),
  style: {
    cssFactsFromSameBytes: [...cssFactKeys],
    cssFactsSurvivingSeam: seamSurvivors,
    cssSelectorSymbolsInSfc: (svelteDoc?.symbols ?? []).filter((s: any) => /selector|rule|declaration/i.test(String(s.kind ?? s.symbolType ?? ""))).length,
    selectorSymbolRowsInStore: Number(cssRows?.c ?? 0),
    cssFileSymbols: (cssParsed?.symbols ?? []).map((s: any) => `${s.kind ?? s.symbolType}:${s.name}`),
    cssSymbolsEarned: [...(cssParsed?.symbols ?? []).map((x: any) => `${x.kind ?? x.symbolType}|${x.name}`)],
    cssSymbolsSurviving, 
    svelteSymbols: (svelteDoc?.symbols ?? []).map((s: any) => `${s.kind ?? s.symbolType}:${s.name}`),
  },
  failed,
}
const OUT = process.argv.find((a) => a.startsWith("--out="))?.slice(6)
if (OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 2))

console.log("")
console.log(`RESULT: ${failed === 0 ? "ALL ASSERTIONS HOLD" : `${failed} ASSERTION(S) FAILED`}`)
try {
  fs.rmSync(workdir, { recursive: true, force: true })
} catch {
  /* temp dir cleanup is best-effort */
}
process.exit(failed === 0 ? 0 : 1)
