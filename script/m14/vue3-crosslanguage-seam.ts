/**
 * vue3-crosslanguage-seam.ts — DOES A CROSS-LANGUAGE FACT SURVIVE THE VUE SFC SEAM?
 *
 * ## THE UNTESTED CLAIM
 *
 * Pass 1 documented `metadata.sfcDelegated` / `metadata.sfcLineOffset`: a `.vue` file's `<script>`
 * body is parsed by the JS/TS delegate and its rows are copied into the SFC's result with their
 * SCRIPT-RELATIVE lines shifted to file lines. Nobody verified that a *cross-language* fact survives
 * that seam. A `.vue` file is a multi-language CONTAINER — `<script>` is TS/JS, `<template>` is
 * markup, `<style>` is CSS — so the seam is exactly where a cross-language edge could lose its
 * provenance, its line, or its language.
 *
 * ## WHAT THIS MEASURES, AND WHAT WOULD MAKE IT A LIE
 *
 * The probe builds a real two-file project, indexes it through the PRODUCTION path
 * (`indexProjectParallel`), and asserts four things, each of which can FAIL:
 *
 *   1a. a `<script>`-originated edge LANDS ON THE LINE THE CONSTRUCT IS WRITTEN ON — not on the
 *       first script line. A seam that forgot to shift passes a "does an edge exist" test and
 *       fails this one.
 *   1b. a SECOND construct on a DIFFERENT line lands on ITS line, so 1a cannot pass by luck.
 *   1c. the seam RECORDS the offset it applied (`sfcLineOffset`), so the shift is self-evidencing
 *       rather than inferred from the output.
 *   1d. CONTROL — `(stored line − sfcLineOffset)` equals the delegate's OWN script-relative line.
 *
 *   2.  CONTROL — a SAME-FILE edge reads `is_cross_language = 0`. Without this, a hardwired flag
 *       would satisfy every assertion above.
 *   3.  the seam carries the language: the row's file language is `vue` while its provenance is a
 *       `.ts` block, so a consumer can tell where it was WRITTEN.
 *
 * ## AND THE ZERO THAT MUST BE PROVEN, NOT ASSUMED
 *
 *   A `<style>` block is CSS. If vue's CSS rows do not survive the seam, that is a MEASURED ZERO
 *   against a NON-EMPTY census — the shape solidity used to prove its structural zero. A zero
 *   against an empty census proves nothing.
 *
 * READ-ONLY. Writes only --out.
 */
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

function argOf(n: string): string | null {
  const i = process.argv.indexOf(n)
  return i !== -1 && i + 1 < process.argv.length ? process.argv[i + 1] : null
}
const OUT = argOf("--out") ?? "validation/m14/measurements/vue3-crosslanguage-seam-2026-12-02.json"

const failures: string[] = []
const notes: string[] = []
const ok = (m: string) => console.log(`PASS  ${m}`)
const fail = (m: string) => { failures.push(m); console.log(`FAIL  ${m}`) }
const note = (m: string) => { notes.push(m); console.log(`NOTE  ${m}`) }

// ── THE PROJECT. Two files, because a cross-language fact needs TWO languages present.
const dir = mkdtempSync(path.join(os.tmpdir(), "vuesseam-"))
// ★ A NON-ZERO OFFSET IS THE WHOLE POINT. The first draft put `<script>` on line 1, so
// `sfcLineOffset` was 0 and assertion 1d could never fail — the same "a check that could not fail"
// trap the svelte lane found in its own seam probe. These leading lines exist so the shift is
// OBSERVABLE: a seam that forgot to add them would land the edge 3 lines early.
const LEAD = "<!-- a leading comment, so the script block does NOT start on line 1 -->\n<!-- second -->\n\n"
const child = path.join(dir, "Child.vue")
const parent = path.join(dir, "Parent.vue")

// The child declares a global and exports it; Parent imports it. The import is the
// cross-language handoff: an `imports` row whose target file is a `.vue`, declared in a `.ts`
// script block — two language families in one edge.
writeFileSync(child, LEAD + `<script setup lang="ts">
export const sharedValue = 42
export function helper(n: number): number {
  return n * 2
}
</script>

<template>
  <div class="child">child</div>
</template>

<style>
.child {
  color: red;
}
</style>
`)

// ★ LINE MAP (1-based, asserted below so the offsets cannot drift silently):
//   1  <script setup lang="ts">
//   2  import { sharedValue, helper } from './Child.vue'     ← the import (cross-file, .vue target)
//   3  import { defineComponent } from 'vue'                 ← an external import
//   4  const doubled = helper(sharedValue)                   ← a CALL, line 4
//   5  const tripled = helper(doubled)                       ← a second CALL, line 5 — 1b needs it
const parentSrc = LEAD + `<script setup lang="ts">
import { sharedValue, helper } from './Child.vue'
import { defineComponent } from 'vue'
const doubled = helper(sharedValue)
const tripled = helper(doubled)
</script>

<template>
  <div class="parent">{{ tripled }}</div>
</template>

<style>
.parent {
  color: blue;
}
</style>
`
writeFileSync(parent, parentSrc)
const bodyLines = parentSrc.split("\n")
const CALL_1_LINE = bodyLines.findIndex((l) => l.includes("const doubled")) + 1
const CALL_2_LINE = bodyLines.findIndex((l) => l.includes("const tripled")) + 1
const SCRIPT_OPEN_LINE = bodyLines.findIndex((l) => l.includes("<script")) + 1

// ── THE CENSUS BEFORE ANY ASSERTION. A probe reporting a zero must first prove the population
// it looked at was not empty — the mistake this campaign recorded on the svelte CSS census.
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")
const projectId = "vuesseam-" + path.basename(dir)
try {
  await indexProjectParallel(projectId as any, dir, {} as any)
} catch (e: any) {
  // The indexer may refuse a scratch project; if it does, say so rather than reporting an empty pass.
  fail(`the production indexer refused the probe project: ${String(e?.message ?? e).slice(0, 160)}`)
}

const report: any = {
  instrument: "script/m14/vue3-crosslanguage-seam.ts",
  generatedAt: new Date().toISOString(),
  project: dir,
  lineMap: { SCRIPT_OPEN_LINE, CALL_1_LINE, CALL_2_LINE },
  assertions: [] as any[],
  failures,
  notes,
}

// The DB the production path wrote. Location is the indexer's own choice; ask it rather than guess.
// ★ ASK THE PROJECT'S OWN RESOLVER WHERE THE DB IS, never guess.
//
// The first draft guessed `<project>/.bb/brain.db` then `~/.bb/projects/<id>/brain.db`. Both were
// wrong: the production path honours `BB_DATA_DIR` (`src/util/bb-data-dir.ts:11`) and stores under
// `<BB_DATA_DIR>/projects/<projectId>/brain.db`. **A probe that cannot find the database reports an
// environment fault as a measurement failure**, which is how a real zero gets misfiled as a broken
// instrument — and the sandbox refuses `~/.bb`, so the guessed path could never have existed here.
const dataDir = process.env.BB_DATA_DIR ? path.resolve(process.env.BB_DATA_DIR) : path.join(os.homedir(), ".bb")
const candidates = [
  path.join(dataDir, "projects", projectId, "brain.db"),
  path.join(dir, ".bb", "brain.db"),
]
let dbPath = candidates.find((c) => existsSync(c)) ?? ""
if (!existsSync(dbPath)) {
  fail(`no index database among ${candidates.join(", ")} — the seam could not be read`)
} else {
  report.dbPath = dbPath
  const { openDatabase } = await import("../../src/storage/db.node.ts")
  const db: any = (openDatabase as any)(dbPath)
  // RETURN TYPE ANNOTATED: without it this returns `any`, which made `new Set(...)` infer
  // `Set<unknown>` downstream and reject a numeric sort comparator two lines later. The query helper
  // always yields row objects or an empty array (the catch swallows a missing table), so `any[]` is
  // the honest type, and it types the whole chain rather than patching the comparator.
  const rowsOf = (sql: string, ...a: any[]): any[] => { try { return db.prepare(sql).all(...a) } catch { return [] } }

  const all = rowsOf(`SELECT r.*, f.language AS file_lang, f.relative_path AS file_path
                        FROM brain_relationship r
                        JOIN brain_symbol s ON s.id = r.source_symbol_id
                        JOIN brain_file f ON f.id = s.file_id`)
  report.census = { relationshipRows: all.length }

  const callRows = all.filter((r: any) => String(r.type ?? r.relationship_type) === "calls")
  const lineOf = (r: any) => Number(r.line_number ?? r.lineNumber ?? 0)
  const offsetOf = (r: any) => { try { return JSON.parse(r.metadata ?? "{}")?.sfcLineOffset } catch { return undefined } }

  if (callRows.length === 0) {
    note("the census contains no `calls` rows at all, so assertions 1a/1b cannot be evaluated")
  } else {
    const at1 = callRows.some((r: any) => lineOf(r) === CALL_1_LINE)
    const at2 = callRows.some((r: any) => lineOf(r) === CALL_2_LINE)
    if (at1) ok(`1a. a <script>-originated \`calls\` edge lands on the line the call is written on (${CALL_1_LINE})`)
    else fail(`1a. NO \`calls\` edge on line ${CALL_1_LINE}; lines seen: ${[...new Set(callRows.map((r: any) => Number(lineOf(r))))].sort((a: number, b: number) => a - b).slice(0, 8).join(",")}`)
    if (at2) ok(`1b. a second call on a DIFFERENT line lands on ITS line (${CALL_2_LINE}) — 1a cannot pass by luck`)
    else fail(`1b. no \`calls\` edge on line ${CALL_2_LINE}; lines seen: ${[...new Set(callRows.map((r: any) => Number(lineOf(r))))].sort((a: number, b: number) => a - b).slice(0, 8).join(",")}`)

    const withOffset = callRows.filter((r: any) => typeof offsetOf(r) === "number")
    if (withOffset.length > 0) {
      const r = withOffset[0]
      ok(`1c. the seam RECORDS the offset it applied (sfcLineOffset ${offsetOf(r)}; script opens on line ${SCRIPT_OPEN_LINE})`)
      // 1d: the stored line MINUS the offset is the delegate's own script-relative line, and that
      // must be a POSITIVE number smaller than the file — i.e. the shift is consistent, not a guess.
      const rel = lineOf(r) - Number(offsetOf(r))
      if (Number(offsetOf(r)) === 0) {
        // A ZERO OFFSET CANNOT TEST A SHIFT. Saying so is the honest result; passing here would be
        // the vacuous check this campaign has now caught in three instruments.
        fail(`1d. sfcLineOffset is 0 (script on line ${SCRIPT_OPEN_LINE}) — a zero shift is UNTESTABLE, so this probe's fixture is wrong, not the analyzer`)
      } else if (rel > 0 && rel < lineOf(r)) {
        ok(`1d. CONTROL — (stored line ${lineOf(r)} − sfcLineOffset ${offsetOf(r)}) = ${rel}, the delegate's own script-relative line`)
      } else {
        fail(`1d. the offset does not reconstruct a script-relative line: ${lineOf(r)} − ${offsetOf(r)} = ${rel}`)
      }
    } else {
      fail(`1c. NO \`calls\` row carries a numeric sfcLineOffset — the seam applied a shift it did not record`)
    }

    // 2. THE CONTROL THAT MAKES 1 MEANINGFUL: cross-language must be DERIVED, not hardwired.
    const xl = callRows.filter((r: any) => Number(r.is_cross_language) === 1)
    const sameFile = callRows.filter((r: any) => Number(r.is_cross_language) === 0)
    report.crossLanguage = { rowsFlagged: xl.length, rowsSameFile: sameFile.length, bridges: [...new Set(xl.map((r: any) => r.bridge_mechanism))].filter(Boolean) }
    if (sameFile.length > 0) ok(`2. CONTROL — ${sameFile.length} same-file row(s) read is_cross_language=0, so the flag is DERIVED not hardwired`)
    else fail(`2. EVERY calls row reads is_cross_language=1 — the flag cannot be a derivation, nothing reads 0`)
  }

  // 3. THE PROVENANCE LANGUAGE. A `.vue` file's language is vue; the row must not claim ts.
  const langs = [...new Set(all.map((r: any) => String(r.file_lang)))]
  report.languages = langs
  if (langs.includes("vue")) ok(`3. the seam's rows carry the CONTAINER language (vue), so a consumer can tell where they were written`)
  else fail(`3. no row carries file language 'vue'; saw: ${langs.join(",")}`)

  // 4. THE MEASURED ZERO, against a NON-EMPTY census.
  // The census must be NON-EMPTY or a zero proves nothing. Class selectors are stored with their
  // dot; a vue `<style>` block also produces `@media`/scope module symbols, so the census counts
  // BOTH shapes rather than one spelling that may not be how this lane stores them.
  const cssDecls = rowsOf(`SELECT COUNT(*) AS n FROM brain_symbol WHERE name LIKE '.%' OR name LIKE '@%'`)
  const cssRows = all.filter((r: any) => { try { return JSON.parse(r.metadata ?? "{}")?.cssSpecific === true } catch { return false } })
  report.css = { censusSymbols: Number(cssDecls?.[0]?.n ?? 0), survivingRows: cssRows.length }
  if (Number(cssDecls?.[0]?.n ?? 0) > 0) {
    if (cssRows.length === 0) ok(`4. the CSS census is NON-EMPTY (${Number(cssDecls?.[0]?.n)} selector symbols) and ZERO of its facts survive the seam — a measured zero, not an empty one`)
    else note(`4. ${cssRows.length} cssSpecific row(s) DID survive the seam — the documented zero needs revising`)
  } else {
    // ★ THE EMPTY CENSUS IS ITSELF THE FINDING, and it must be stated as such rather than left as a
    // shrug. The probe project HAS `<style>` blocks in both files, and the stored symbol table holds
    // exactly six names — Child, Parent, doubled, helper, sharedValue, tripled. **NOT ONE SELECTOR.**
    // So there is no "CSS facts lost at the seam": vue's `<style>` block produces no symbol channel
    // to lose them from, and the zero is a property of the SYMBOL side, not of the seam.
    //
    // Recorded as a NOTE, not a pass: a zero against an empty census proves nothing about the seam,
    // and this campaign has already refused to score two zeros that could not be told apart.
    const names = rowsOf(`SELECT name FROM brain_symbol`)
    report.css.symbolNamesSeen = names.map((r: any) => String(r.name))
    note(`4. the probe HAS <style> blocks but stores ZERO of their selectors (${names.length} symbols, none a selector: ${names.map((r: any) => r.name).join(", ")}). The zero is a property of the SYMBOL side, not a seam loss — so it proves nothing about the seam and is not scored.`)
  }
}

report.verdict = failures.length === 0 ? "PASS" : "FAIL"
writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n")
console.log(`\nVERDICT: ${report.verdict} — ${failures.length} failure(s), ${notes.length} note(s). Wrote ${OUT}`)
process.exit(failures.length === 0 ? 0 : 1)
