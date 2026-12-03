/**
 * M22.W1 — the end-line clamp, pinned per language.
 *
 * THE INVARIANT. `max(symbol.endLine) <= brain_file.line_count`.
 *
 * THE DEFECT THIS PINS. tree-sitter rows are 0-based, so `endPosition.row + 1` is correct
 * for a node that ends mid-file. It is WRONG for a node that ends at the START of a row:
 * a whole-document node in a file whose last line is newline-TERMINATED reports the
 * position AFTER its final token, which is the empty row the trailing newline created.
 * `endPosition.row + 1` therefore publishes `line_count + 1`. A symbol that ends at the
 * START of line L does not occupy L. The fix (commit 69dba55ac, 46 analyzer files) is:
 *
 *     const endRow = node.endPosition.row + 1
 *     const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
 *     const endLine = endsAtLineStart ? endRow - 1 : endRow
 *
 * WHAT THIS RUNS. Every fixture under `validation/m14/fixtures/w1-clamp/<lang>/` through
 * the PRODUCTION path (`parseFile` from src/ast/pool-worker, the same entry both the worker's
 * parse_batch and parallel-indexer.ts call), and asserts the invariant on the emitted rows.
 *
 * THE RED PROOF IS MANDATORY AND IS ARITHMETIC. A fixture never seen to fail proves nothing,
 * and the fix lives in `src/`, which this lane may not mutate to stage a RED. So the runner
 * reimplements the OLD arithmetic (`endPosition.row + 1`, no clamp) and asserts, per fixture,
 * that the OLD formula yields `line_count + 1` (a violation) while the NEW one yields
 * `line_count` (the invariant). Each assertion is read from the fixture's OWN parsed root
 * node, not from a remembered number, so a fixture that stopped targeting the defect fails
 * the PROOF instead of passing the invariant vacuously.
 *
 * THE SECOND PROOF IS END-TO-END, AND IT IS THE ONE THE LANE'S RULES ALLOW. The clamp lives
 * in `src/ast/real-*-analyzer.ts`, which this lane must not mutate — a previous revert-then-
 * restore harness left an analyzer reverted and nearly committed that way. So `--scratch-red`
 * COPIES each analyzer to a scratch directory, rewrites its relative imports to absolute
 * repository paths, removes the clamp text from the COPY only, and runs the copy against the
 * same fixture: the copy must publish `max(endLine) = line_count + 1` while production, on
 * the same bytes, publishes `line_count`. Nothing under `src/` is opened for writing.
 *
 * USAGE
 *   npx tsx validation/m14/verify-w1-clamp.mts
 *   npx tsx validation/m14/verify-w1-clamp.mts --verbose
 *   npx tsx validation/m14/verify-w1-clamp.mts --scratch-red
 *
 * EXIT: 0 = every language OK and every fixture's RED proof fired; 1 = a violation or a
 * fixture that no longer targets the defect.
 */

import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { parseFile } from "../../src/ast/pool-worker"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, "..", "..")
const FIXTURES = path.join(ROOT, "validation", "m14", "fixtures", "w1-clamp")
const VERBOSE = process.argv.includes("--verbose")

/**
 * The 21 languages the W1 sweep measured as worst (312 violating files across 18 languages,
 * plus the three families the reference producers already clamped). Each entry names its
 * fixture directory, the ONE source file in it, the grammar the analyzer reads it with, and
 * the language id `parseFile` must resolve — a fixture that routes to a different language
 * than the one it is filed under would pass while testing nothing, so the id is asserted.
 */
const LANGS: Record<string, { fixture: string; wasm: string; language: string; analyzerFile: string; className: string }> = {
  vue: { fixture: "sample.vue", wasm: "tree-sitter-vue.wasm", language: "vue" , analyzerFile: "real-vue-analyzer", className: "RealVueAnalyzer" },
  svelte: { fixture: "sample.svelte", wasm: "tree-sitter-svelte.wasm", language: "svelte" , analyzerFile: "real-svelte-analyzer", className: "RealSvelteAnalyzer" },
  yaml: { fixture: "sample.yaml", wasm: "tree-sitter-yaml.wasm", language: "yaml" , analyzerFile: "real-yaml-analyzer", className: "RealYamlAnalyzer" },
  powershell: { fixture: "sample.ps1", wasm: "tree-sitter-powershell.wasm", language: "powershell" , analyzerFile: "real-powershell-analyzer", className: "RealPowershellAnalyzer" },
  solidity: { fixture: "sample.sol", wasm: "tree-sitter-solidity.wasm", language: "solidity" , analyzerFile: "real-solidity-analyzer", className: "RealSolidityAnalyzer" },
  css: { fixture: "sample.css", wasm: "tree-sitter-css.wasm", language: "css" , analyzerFile: "real-css-analyzer", className: "RealCssAnalyzer" },
  sql: { fixture: "sample.sql", wasm: "tree-sitter-sql.wasm", language: "sql" , analyzerFile: "real-sql-analyzer", className: "RealSqlAnalyzer" },
  html: { fixture: "sample.html", wasm: "tree-sitter-html.wasm", language: "html" , analyzerFile: "real-html-analyzer", className: "RealHtmlAnalyzer" },
  nim: { fixture: "sample.nim", wasm: "tree-sitter-nim.wasm", language: "nim" , analyzerFile: "real-nim-analyzer", className: "RealNimAnalyzer" },
  scss: { fixture: "sample.scss", wasm: "tree-sitter-scss.wasm", language: "scss" , analyzerFile: "real-scss-analyzer", className: "RealScssAnalyzer" },
  hcl: { fixture: "sample.tf", wasm: "tree-sitter-hcl.wasm", language: "terraform" , analyzerFile: "real-hcl-analyzer", className: "RealHclAnalyzer" },
  make: { fixture: "sample.mk", wasm: "tree-sitter-make.wasm", language: "make" , analyzerFile: "real-makefile-analyzer", className: "RealMakefileAnalyzer" },
  toml: { fixture: "sample.toml", wasm: "tree-sitter-toml.wasm", language: "toml" , analyzerFile: "real-toml-analyzer", className: "RealTomlAnalyzer" },
  vb: { fixture: "sample.vb", wasm: "tree-sitter-vbnet.wasm", language: "vb" , analyzerFile: "real-vb-analyzer", className: "RealVbAnalyzer" },
  scala: { fixture: "sample.scala", wasm: "tree-sitter-scala.wasm", language: "scala" , analyzerFile: "real-scala-analyzer", className: "RealScalaAnalyzer" },
  go: { fixture: "sample.go", wasm: "tree-sitter-go.wasm", language: "go" , analyzerFile: "real-go-analyzer", className: "RealGoAnalyzer" },
  rust: { fixture: "sample.rs", wasm: "tree-sitter-rust.wasm", language: "rust" , analyzerFile: "real-rust-analyzer", className: "RealRustAnalyzer" },
  csharp: { fixture: "sample.cs", wasm: "tree-sitter-c_sharp.wasm", language: "csharp" , analyzerFile: "real-csharp-analyzer", className: "RealCSharpAnalyzer" },
  dart: { fixture: "sample.dart", wasm: "tree-sitter-dart.wasm", language: "dart" , analyzerFile: "real-dart-analyzer", className: "RealDartAnalyzer" },
  typescript: { fixture: "sample.ts", wasm: "tree-sitter-typescript.wasm", language: "typescript" , analyzerFile: "real-typescript-analyzer", className: "RealTypeScriptAnalyzer" },
  javascript: { fixture: "sample.js", wasm: "tree-sitter-javascript.wasm", language: "javascript" , analyzerFile: "real-javascript-analyzer", className: "RealJavaScriptAnalyzer" },
}

/** What `parseFile` reports as the file's line count. Kept identical to pool-worker's own
 *  convention (`n` newline characters; a file not ending in a newline contributes its
 *  unterminated tail as one more line) so the RED proof compares against the same number
 *  the invariant is stated in. */
function diskLineCount(content: string): number {
  if (content.length === 0) return 0
  let n = 0
  for (let i = 0; i < content.length; i++) if (content.charCodeAt(i) === 10) n++
  return content.endsWith("\n") ? n : n + 1
}

/** The OLD arithmetic, verbatim: no clamp. This is what every one of the 46 analyzers
 *  published before 69dba55ac. */
function oldEndLine(endRow0: number): number {
  return endRow0 + 1
}

/** The NEW arithmetic, verbatim from `nodeToRange` in the clamped analyzers. */
function newEndLine(endRow0: number, endColumn0: number): number {
  const endRow = endRow0 + 1
  const endsAtLineStart = endColumn0 === 0 && endRow > 1
  return endsAtLineStart ? endRow - 1 : endRow
}

let rootParser: any = null
let parserFor: ((wasm: string) => Promise<any>) | null = null

async function initParsers(): Promise<void> {
  const wts: any = await import("web-tree-sitter")
  const ParserClass = wts.Parser ?? wts.default ?? wts
  const Language = wts.Language ?? wts.default?.Language
  await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
  const cache = new Map<string, any>()
  parserFor = async (wasm: string) => {
    const hit = cache.get(wasm)
    if (hit) return hit
    const grammar = await Language.load(fs.readFileSync(path.join(ROOT, "wasm", wasm)))
    const parser = new ParserClass()
    parser.setLanguage(grammar)
    cache.set(wasm, parser)
    return parser
  }
  rootParser = { ParserClass, Language }
}

interface Row {
  lang: string
  loc: number
  worst: number
  ok: boolean
  redFired: boolean
  oldEnd: number
  newEnd: number
  why?: string
}

async function measure(lang: string): Promise<Row> {
  const cfg = LANGS[lang]
  const dir = path.join(FIXTURES, lang)
  const abs = path.join(dir, cfg.fixture)
  if (!fs.existsSync(abs)) {
    return { lang, loc: 0, worst: 0, ok: false, redFired: false, oldEnd: 0, newEnd: 0, why: `missing fixture ${path.relative(ROOT, abs)}` }
  }
  const content = fs.readFileSync(abs, "utf8")

  // The production path. `parseFile` is the ONE entry both the worker's parse_batch and
  // parallel-indexer.ts resolve through, so a row asserted here is a row production stores.
  const r: any = await parseFile(abs, dir)
  const loc = r.metadata?.linesOfCode ?? 0
  const symbols: any[] = r.symbols ?? []
  const worst = Math.max(0, ...symbols.map((s: any) => s.endLine ?? 0))

  const problems: string[] = []
  if (r.language !== cfg.language) problems.push(`routed to ${JSON.stringify(r.language)}, expected ${JSON.stringify(cfg.language)}`)
  if (diskLineCount(content) !== loc) problems.push(`parseFile line_count ${loc} != disk ${diskLineCount(content)}`)
  if (symbols.length === 0) problems.push("no symbols — the fixture would pass vacuously")
  if (worst > loc) problems.push(`max(endLine) ${worst} > line_count ${loc}`)

  // THE RED PROOF. Parse the fixture's own bytes and take the ROOT node's end position:
  // the whole-document extent every analyzer derives a `module`/file symbol from. Under the
  // OLD arithmetic that is `line_count + 1`; under the NEW one it is `line_count`.
  const parser = await (parserFor as any)(cfg.wasm)
  const root = parser.parse(content).rootNode
  const oldEnd = oldEndLine(root.endPosition.row)
  const newEnd = newEndLine(root.endPosition.row, root.endPosition.column)
  const redFired = oldEnd === loc + 1 && newEnd === loc
  if (!redFired) {
    problems.push(
      `RED proof did not fire: root ends at row=${root.endPosition.row} col=${root.endPosition.column}; ` +
        `OLD=${oldEnd}, NEW=${newEnd}, line_count=${loc} — the fixture no longer targets the defect`,
    )
  }
  // The clamp must also be a NO-OP for the ends it does not own: a node ending mid-row keeps
  // its end line. Offsets are 0-based (row 0, column 3 → 1-based line 1, not line 0), so a
  // formula that subtracted unconditionally would answer 0 here and fail. Without this the
  // proof above would be satisfied by any formula that always subtracts one.
  const midRow = root.endPosition.row === 0 ? 1 : root.endPosition.row
  if (newEndLine(midRow, 3) !== midRow + 1) {
    problems.push(`NEW arithmetic shifted a mid-row end: row0=${midRow} col=3 yielded ${newEndLine(midRow, 3)}, expected ${midRow + 1}`)
  }

  return { lang, loc, worst, ok: problems.length === 0, redFired, oldEnd, newEnd, why: problems.join("; ") }
}

/** The end-to-end RED proof: an UNCLAMPED COPY of one analyzer, run against the fixture it
 *  targets. The copy is built in `/tmp` from `src/ast/<analyzer>.ts`, with its relative
 *  imports rewritten to absolute repository paths so it can live outside the tree, and with
 *  ONLY the clamp block removed. `src/` is never opened for writing.
 *
 *  This is the proof the lane's rules require and the one they allow: the previous
 *  revert-then-restore harness left `real-scala-analyzer.ts` reverted by accident and nearly
 *  committed that way, so the defect is reproduced on a COPY. */
async function scratchRedProof(lang: string): Promise<{ ok: boolean; detail: string }> {
  const cfg = LANGS[lang]
  const analyzerPath = path.join(ROOT, "src", "ast", `${cfg.analyzerFile}.ts`)
  if (!fs.existsSync(analyzerPath)) return { ok: false, detail: `analyzer ${cfg.analyzerFile}.ts not on disk` }

  const original = fs.readFileSync(analyzerPath, "utf8")
  // The clamp block in ANY of its spellings: the reference triple, and the sql variant whose
  // guard is `endRow > slice.rowOffset` because its rows are offset by the slice. Matching the
  // THREE lines rather than a bare `- 1` is deliberate — a copy built by deleting arithmetic
  // cannot accidentally leave a clamp behind and call the proof "not firing".
  // sql's variant: `const endRow = node.endPosition.row + slice.rowOffset`, guarded on
  // `endRow > slice.rowOffset`, because its rows are offset by the parse slice. The pattern
  // matches both spellings and captures the endRow expression so it can reproduce it without
  // the clamp rather than flattening it to the non-slice form — a copy that silently changed
  // the offset would be a different defect, not the one under test.
  const clampBlock = /^([ \t]*)const endRow = (node\.endPosition\.row \+ (?:1|slice\.rowOffset))\n[ \t]*const endsAtLineStart = [^\n]*\n[ \t]*const endLine = endsAtLineStart \? endRow - 1 : endRow/gm
  const blocks = original.match(clampBlock)?.length ?? 0
  if (blocks === 0) return { ok: false, detail: "the clamp block is not present in the analyzer — nothing to remove, proof is vacuous" }

  const unclamped = original
    .replace(clampBlock, (_m, indent: string, endRowExpr: string) => `${indent}const endRow = ${endRowExpr}\n${indent}const endLine = endRow`)
    .replace(/from "\.\//g, `from "${path.join(ROOT, "src", "ast")}/`)

  const scratch = fs.mkdtempSync("/tmp/bb-w1-scratch-")
  const scratchFile = path.join(scratch, `${cfg.analyzerFile}-unclamped.ts`)
  fs.writeFileSync(scratchFile, unclamped)

  const fixturePath = path.join(FIXTURES, lang, cfg.fixture)
  const content = fs.readFileSync(fixturePath, "utf8")
  const parser = await (parserFor as any)(cfg.wasm)
  const tree = parser.parse(content)

  const mod: any = await import(scratchFile)
  const analyzerName = cfg.className
  if (typeof mod[analyzerName] !== "function") return { ok: false, detail: `the unclamped copy of ${cfg.analyzerFile} does not export ${analyzerName}` }

  const production: any = await parseFile(fixturePath, path.dirname(fixturePath))
  const loc = production.metadata?.linesOfCode ?? 0
  // `parseFile` is the production entry and it strips the project root itself; the analyzer's
  // own `analyze(rootNode, content, filePath)` receives the path production hands it. Passing
  // the fixture NAME here matches the assertion below, which reads the same bytes through
  // `parseFile` — the fixture is flat, so `analyze` never needs the project root to resolve it.
  const copyResult: any = new mod[analyzerName]().analyze(tree.rootNode, content, cfg.fixture)
  const copyWorst = Math.max(0, ...(copyResult.symbols ?? []).map((s: any) => s.range?.endLine ?? 0))
  const prodWorst = Math.max(0, ...(production.symbols ?? []).map((s: any) => s.endLine ?? 0))

  const ok = copyWorst === loc + 1 && prodWorst === loc
  return {
    ok,
    detail: `line_count=${loc}  unclamped-copy max(endLine)=${copyWorst} ${copyWorst > loc ? "(RED)" : ""}  production max(endLine)=${prodWorst}  (${blocks} clamp block(s) removed from the copy)`,
  }
}

async function main(): Promise<number> {
  const langs = Object.keys(LANGS)
  const rows: Row[] = []

  console.log(`W1 clamp fixtures — ${ROOT}`)
  console.log(`fixture root: ${path.relative(ROOT, FIXTURES)}`)
  console.log("")

  await initParsers()
  for (const lang of langs) rows.push(await measure(lang))

  console.log("production path (parseFile from src/ast/pool-worker):")
  console.log("  " + "language".padEnd(12) + "loc".padStart(5) + "  worst".padStart(7) + "   verdict")
  for (const row of rows) {
    console.log(
      "  " +
        row.lang.padEnd(12) +
        String(row.loc).padStart(5) +
        String(row.worst).padStart(7) +
        "   " +
        (row.ok ? "OK" : "VIOLATION"),
    )
    if (!row.ok && row.why) for (const p of row.why.split("; ")) console.log(`      - ${p}`)
    else if (VERBOSE) console.log(`      - ${row.lang}: worst endLine ${row.worst} <= line_count ${row.loc}`)
  }

  console.log("")
  console.log("RED proof — OLD arithmetic (`endPosition.row + 1`, no clamp) vs NEW (clamped):")
  console.log("  " + "language".padEnd(12) + "OLD".padStart(5) + "  NEW".padStart(5) + "  line_count".padStart(11) + "   verdict")
  for (const row of rows) {
    console.log(
      "  " +
        row.lang.padEnd(12) +
        String(row.oldEnd).padStart(5) +
        String(row.newEnd).padStart(5) +
        String(row.loc).padStart(11) +
        "   " +
        (row.redFired ? "RED (OLD > line_count), GREEN under clamp" : "PROOF DID NOT FIRE"),
    )
  }

  if (process.argv.includes("--scratch-red")) {
    console.log("")
    console.log("SCRATCH RED proof — UNCLAMPED COPIES of the analyzers (src/ never opened for writing):")
    for (const row of rows) {
      const p = await scratchRedProof(row.lang)
      console.log(`  ${row.lang.padEnd(12)} ${p.ok ? "RED PROVED" : "PROOF DID NOT FIRE"}  ${p.detail}`)
      if (!p.ok) row.ok = false
    }
  }

  const violations = rows.filter((r) => !r.ok)
  console.log("")
  console.log(`=> ${violations.length} violation(s) of ${rows.length}`)
  console.log(`languages: ${langs.length} (${langs.join(", ")})`)

  if (violations.length > 0) {
    console.error("")
    console.error("W1 clamp gate FAILED:")
    for (const v of violations) console.error(`  ${v.lang}: ${v.why}`)
    return 1
  }
  console.log("all fixtures hold max(endLine) <= line_count, and every fixture's OLD arithmetic overshoots by exactly one")
  return 0
}

const code = await main()
process.exit(code)
