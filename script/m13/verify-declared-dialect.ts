// script/m13/verify-declared-dialect.ts
//
// Reported on 0.1.8: "24 Font Awesome LESS/SCSS syntax errors and the 1 >5 MB
// skipped file remain."
//
// `.less` and `.sass` are routed to the CSS grammar because no LESS or
// indented-Sass grammar is bundled (src/ast/engine.ts documents them as DECLARED).
// The CSS grammar does not understand `@variable`, mixin guards or indentation, so
// it warns about constructs the file uses CORRECTLY. Reporting those as the FILE
// having a syntax error is the wrong claim: the analyzer is incomplete, not the
// file. They are now counted as declared-dialect files instead.
//
// ── W24 (wave 3): THIS GATE USED TO ASSERT ON SOURCE TEXT, SO ALL 7 CHECKS PASSED
//    ON A FILE THAT CONTAINED ONLY THE COMMENTS ────────────────────────────────
//
// Every check was `check(label, /regex/.test(sourceText))` over the TEXT of
// `src/ast/parallel-indexer.ts` and `src/ast/engine.ts` — no import of the indexer, no
// call, no behaviour. Measured: those 7 assertions, fed a string that consisted only of
// `//` comments echoing each pattern's own match, reported `7 of 7 PASSED` and exited 0.
// Deleting the `if (rawSyntaxErrors && declaredDialect) { declaredDialectMetrics.files++
// }` body and leaving its text in a comment also kept the gate green. A gate whose
// verdict is independent of the code it claims to verify is not a gate — this is the
// same defect ledger D15 recorded for the backbone gate, unfixed in the one gate that
// certifies the M13 dialect classifier.
//
// THE FIX is a RE-WRITE, not a looser regex. Each of the 7 claims is now a MEASUREMENT
// over a real fixture driven through the SHIPPED entry points, read back from the store.
// The claim labels are kept because the claims are unchanged; what changed is that the
// gate OBSERVES them instead of grepping for them.
//
// TWO HONEST LIMITS, stated so the count is not oversold:
//
//   1. "the counter is exported so a reader can see it" is not a claim that any REPORT
//      prints it. It is exported and it is incremented, and that is what is measured;
//      whether a user sees it is ledger W23's question, not this gate's. The label does
//      not imply the stronger claim.
//   2. The `.scss` "own grammar" half is measured as a real parse (the scss grammar reads
//      braced `$var`/`@mixin`/`@include` with zero warnings, the CSS grammar does not),
//      not by asserting on the `resolveWasm` switch text. The payload is the property;
//      the plumbing that delivers it is not asserted.
//
// CAN IT FAIL? Yes, and the proof is REQUIRED here rather than claimed. The gate plants
// the PRE-FIX guard (`hasSyntaxErrors = rawSyntaxErrors`, i.e. no declared-dialect
// suppression) into a THROWAWAY COPY of `src/`, re-runs the same store measurement
// against that copy, and requires the copy to report the two declared-dialect rows as
// flagged. A gate that has never been seen to fail does not exist, and this one
// re-proves it on every run.
//
// Run: npx tsx script/m13/verify-declared-dialect.ts
// Wired: `npm run verify:declared-dialect`, and in the `verify` chain.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { spawnSync } from "node:child_process"

let failures = 0
let checks = 0
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) console.log(`  ok: ${label}`)
  else { failures++; console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

const root = path.resolve(import.meta.dirname, "../..")

console.log("M13 declared-dialect parse limits\n")

// ── the fixture ──────────────────────────────────────────────────────────────
//
// One file per claim, all in ONE project so a single run measures the DISCRIMINATION
// (declared dialect vs genuinely broken) rather than two runs that could differ for any
// other reason.
const FIX = mkdtempSync(path.join(tmpdir(), "bb-declared-dialect-"))
const PROJ = path.join(FIX, "proj")
const DATA = path.join(FIX, "data")
mkdirSync(PROJ, { recursive: true })
writeFileSync(path.join(PROJ, "package.json"), '{"name":"declared-dialect-fixture","version":"1.0.0","type":"module"}\n')

// The reported shape: LESS constructs the CSS grammar cannot read.
const LESS_BODY = [
  "@brand: #1a5fb4;",
  ".mixin(@pad) { padding: @pad; }",
  ".card { .mixin(12px); color: @brand; }",
  "",
].join("\n")
// The reported shape: INDENTED Sass — no braces, no semicolons.
const SASS_BODY = [
  "$brand: #1a5fb4",
  "=card-surface($pad)",
  "  padding: $pad",
  "  border: 1px solid $brand",
  ".card",
  "  +card-surface(12px)",
  "  color: $brand",
  "",
].join("\n")
// scss is its OWN grammar: the SAME constructs, braced. It must parse CLEAN.
const SCSS_BODY = [
  "$brand: #1a5fb4;",
  "@mixin card-surface($pad) { padding: $pad; border: 1px solid $brand; }",
  ".card { @include card-surface(12px); color: $brand; }",
  "",
].join("\n")
// Genuinely broken CSS: an unclosed block. A real syntax error, not a dialect limit.
const BROKEN_CSS = ".a { color: red;\n.b { }\n"
// A `.less` file with NO dialect constructs: it must NOT be counted. Without this row the
// counter check would pass for a counter that increments on every file it sees.
const CLEAN_LESS = ".plain { color: #333; padding: 4px; }\n"

writeFileSync(path.join(PROJ, "dialect.less"), LESS_BODY)
writeFileSync(path.join(PROJ, "dialect.sass"), SASS_BODY)
writeFileSync(path.join(PROJ, "dialect.scss"), SCSS_BODY)
writeFileSync(path.join(PROJ, "broken.css"), BROKEN_CSS)
writeFileSync(path.join(PROJ, "clean.less"), CLEAN_LESS)

// The mutant probe, written to disk inside the throwaway copy. Kept as a separate file
// rather than assembled at run time so the proof is readable source.
const MUTANT_PROBE = `// Emitted by script/m13/verify-declared-dialect.ts — the RED-capable proof.
// Runs the SAME store measurement as the gate, against a copy of src/ whose
// declared-dialect guard has been replaced by the PRE-FIX form.
const ROOT = process.env.BB_W24_MUTANT_ROOT!
const PROJ = process.env.BB_W24_MUTANT_PROJ!
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_EMBEDDING_DISABLED = "1"
const { getProjectId } = await import(ROOT + "/src/util/project-id.ts")
const { BrainDatabase } = await import(ROOT + "/src/brain/database.ts")
const { indexProjectParallel } = await import(ROOT + "/src/ast/parallel-indexer.ts")
const projectId = getProjectId(PROJ)
await indexProjectParallel(projectId, PROJ, {})
const raw: any = await BrainDatabase.getRawInstance(projectId)
const rows = raw
  .prepare("SELECT relative_path, has_syntax_errors FROM brain_file")
  .all() as Array<{ relative_path: string; has_syntax_errors: number }>
const get = (p: string) => rows.find((r) => r.relative_path === p)
console.log(
  "MUTANT_RESULT " +
    JSON.stringify({
      less_syntax_errors: get("dialect.less")?.has_syntax_errors ?? null,
      sass_syntax_errors: get("dialect.sass")?.has_syntax_errors ?? null,
      broken_css_syntax_errors: get("broken.css")?.has_syntax_errors ?? null,
    }),
)
`

try {
  // ── 1. engine.ts routing: scss has its OWN grammar, measured by PARSING ────
  //
  // The old check was `/tree-sitter-scss\.wasm/.test(engineText)`. This asks the engine
  // what it does: `.scss` must resolve to `scss`, and the scss grammar must read the
  // braced `$var`/`@mixin`/`@include` fixture with NO warnings. A routing that sent scss
  // back to the CSS grammar would parse the same fixture with warnings and fail here.
  {
    // FAIL CLOSED, not crash: a tree whose `src/` does not export the engine is a tree
    // this gate cannot verify, and a stack trace is not a verdict. `ASTEngine` is left
    // undefined and every check below reports it, so the count stays honest (0 passed)
    // and the exit is still 1.
    let ASTEngine: any = undefined
    try {
      ;({ ASTEngine } = await import("../../src/ast/engine.ts"))
    } catch (e) {
      ASTEngine = undefined
    }
    const detects = (p: string): string | undefined => {
      try {
        return ASTEngine?.detectLanguage?.(p)
      } catch {
        return undefined
      }
    }
    const parseOrNull = async (p: string, body: string): Promise<any> => {
      try {
        return ASTEngine?.parseFile ? await ASTEngine.parseFile(p, body, {}) : null
      } catch {
        return null
      }
    }
    const detected = {
      scss: detects("a.scss"),
      sass: detects("a.sass"),
      less: detects("a.less"),
    }
    check("engine.ts routes scss to its own grammar", detected.scss === "scss", `detectLanguage(a.scss)=${detected.scss}`)

    const scssParsed: any = await parseOrNull(path.join(PROJ, "dialect.scss"), SCSS_BODY)
    const scssWarnings = (scssParsed?.errors ?? []).filter((e: any) => e.severity === "warning")
    check(
      "engine.ts routes scss to its own grammar — the scss grammar READS the `$var`/`@mixin`/`@include` fixture with no warnings",
      !!scssParsed && scssWarnings.length === 0,
      `${scssWarnings.length} warning(s); language=${scssParsed?.language ?? "(no parse)"}`,
    )

    // ── 2. `.sass`/`.less` are DECLARED on the CSS grammar, and DO warn ───────
    //
    // "Declared" is only honest if the limitation is real: both must reach a grammar and
    // both must warn on the dialect fixture. `.less` must share the CSS grammar — that is
    // the declared claim — while `.scss` above must not.
    check(
      "engine.ts declares .sass/.less on the CSS wasm",
      detected.less === "css" && detected.sass === "sass",
      `less=${detected.less} sass=${detected.sass} (declared: less -> css, sass -> its declared lane over the css grammar)`,
    )
    const lessParsed: any = await parseOrNull(path.join(PROJ, "dialect.less"), LESS_BODY)
    const sassParsed: any = await parseOrNull(path.join(PROJ, "dialect.sass"), SASS_BODY)
    const lessWarns = (lessParsed?.errors ?? []).filter((e: any) => e.severity === "warning").length
    const sassWarns = (sassParsed?.errors ?? []).filter((e: any) => e.severity === "warning").length
    check(
      "engine.ts declares .sass/.less on the CSS wasm — both DO warn on the dialect constructs, so the limitation is real and not only documented",
      !!lessParsed && !!sassParsed && lessWarns > 0 && sassWarns > 0,
      `less warnings=${lessWarns} sass warnings=${sassWarns}`,
    )
  }

  // ── 3. the indexer, driven end to end through the SHIPPED entry point ──────
  //
  // Everything below reads the STORE. Nothing here greps a source file.
  //
  // FAIL CLOSED, same as the static half: a tree whose `src/` does not export the
  // store or the indexer is a tree this gate CANNOT verify, and the honest report is
  // "the measurement could not run", never a stack trace that a caller reading only the
  // exit code would score as a crash rather than a verdict.
  process.env.BB_NO_AUTO_REFRESH = "1"
  process.env.BB_EMBEDDING_DISABLED = "1"
  process.env.BB_DATA_DIR = DATA

  let storeReady = ""
  let getProjectId: any = undefined
  let BrainDatabase: any = undefined
  let indexer: any = undefined
  try {
    ;({ getProjectId } = await import("../../src/util/project-id.ts"))
    ;({ BrainDatabase } = await import("../../src/brain/database.ts"))
    indexer = await import("../../src/ast/parallel-indexer.ts")
  } catch (e) {
    storeReady = `the fixture could not load the shipped store/indexer: ${(e as Error)?.message ?? String(e)}`
  }

  const declaredDialectMetrics: any = indexer?.declaredDialectMetrics
  type Row = { relative_path: string; language: string | null; has_syntax_errors: number; error_report_len: number }
  let counterBefore = NaN
  let projectId: any = undefined
  let runError = storeReady
  let rows: Row[] = []

  if (!runError) {
    counterBefore = Number(declaredDialectMetrics?.files ?? NaN)
    try {
      projectId = (getProjectId as any)(PROJ)
      await indexer.indexProjectParallel(projectId, PROJ, {})
    } catch (e) {
      runError = (e as Error)?.message ?? String(e)
    }
  }

  if (!runError) {
    try {
      const raw: any = await BrainDatabase.getRawInstance(projectId)
      rows = raw
        .prepare(
          "SELECT relative_path, language, has_syntax_errors, " +
            "COALESCE(LENGTH(error_report), 0) AS error_report_len FROM brain_file ORDER BY relative_path",
        )
        .all() as Row[]
    } catch (e) {
      runError = `the fixture store could not be read back: ${(e as Error)?.message ?? String(e)}`
    }
  }
  const byPath = new Map(rows.map((r) => [r.relative_path, r]))
  const rowOf = (p: string): Row | undefined => byPath.get(p)

  check("the fixture index run succeeded", runError === "", runError || `${rows.length} file row(s) stored`)

  // ── 3a. the indexer names the declared dialects ───────────────────────────
  //
  // A `.less` file must be stored on the CSS grammar (`language: "css"`) — that is what
  // "declared on the CSS wasm" means IN THE INDEX — and a `.sass` file on its declared
  // lane. Both rows must exist; a run that skipped them cannot satisfy this silently.
  {
    const less = rowOf("dialect.less")
    const sass = rowOf("dialect.sass")
    check(
      "the indexer names the declared dialects",
      !!less && less.language === "css" && !!sass && sass.language === "sass",
      `dialect.less language=${less?.language} dialect.sass language=${sass?.language} (declared: less -> css)`,
    )
  }

  // ── 3b. a declared-dialect warning does NOT set hasSyntaxErrors ────────────
  //
  // THE CORE CLAIM, and the one the old gate could not test at all. Two halves, both
  // required:
  //   ADMIT   the declared-dialect rows are NOT flagged;
  //   REFUSE  a genuinely broken `.css` in the SAME run IS flagged.
  // Without the REFUSE half, a blanket `hasSyntaxErrors = false` would pass.
  {
    const less = rowOf("dialect.less")
    const sass = rowOf("dialect.sass")
    const broken = rowOf("broken.css")
    check(
      "a declared-dialect parse warning does NOT set hasSyntaxErrors",
      !!less && less.has_syntax_errors === 0 && !!sass && sass.has_syntax_errors === 0,
      `dialect.less=${less?.has_syntax_errors} dialect.sass=${sass?.has_syntax_errors}`,
    )
    check(
      "the guard is NOT a blanket suppression: a genuinely broken .css in the SAME run is still flagged",
      !!broken && broken.has_syntax_errors === 1,
      `broken.css has_syntax_errors=${broken?.has_syntax_errors} (expected 1 — an unclosed block is a real error, not a dialect limit)`,
    )
  }

  // ── 3c. raw parse warnings are still stored, not discarded ────────────────
  {
    const less = rowOf("dialect.less")
    const sass = rowOf("dialect.sass")
    check(
      "raw parse warnings are still stored, not discarded",
      !!less && less.error_report_len > 0 && !!sass && sass.error_report_len > 0,
      `dialect.less error_report=${less?.error_report_len}B dialect.sass error_report=${sass?.error_report_len}B`,
    )
  }

  // ── 3d. declared-dialect files are COUNTED — and only those ───────────────
  //
  // The counter must rise by EXACTLY the two rows that warned AND are declared dialects.
  // `clean.less` is the discriminator: a counter that counted every `.less`, or every file
  // with an error report, would report 3 here.
  {
    const counterAfter = Number(declaredDialectMetrics?.files ?? NaN)
    const delta = counterAfter - counterBefore
    check(
      "declared-dialect files are COUNTED",
      delta === 2,
      `declaredDialectMetrics.files rose by ${Number.isFinite(delta) ? delta : "NaN"} (expected 2: dialect.less + dialect.sass; clean.less has NO dialect constructs and must not count)`,
    )
  }

  // ── 3e. the counter is exported so a reader can see it ────────────────────
  //
  // This is the check a text scrape CANNOT perform: it imports the live module and reads
  // the object itself. A comment naming the export has no such object.
  {
    const exported = indexer?.declaredDialectMetrics
    check(
      "the counter is exported so a reader can see it",
      exported !== undefined &&
        typeof exported === "object" &&
        typeof exported.files === "number" &&
        Number.isFinite(exported.files),
      `imported declaredDialectMetrics = ${JSON.stringify(exported)}`,
    )
  }

  // ── 4. the gate's own RED proof: plant the pre-fix guard, require RED ──────
  //
  // A gate that has never been seen to fail does not exist. This copies `src/` to a
  // throwaway directory, replaces the declared-dialect guard with the PRE-FIX form
  // (`hasSyntaxErrors = rawSyntaxErrors`, no suppression), and re-runs the SAME store
  // measurement against that copy. If the copy's `.less`/`.sass` rows come back flagged,
  // the guard is load-bearing and this gate can detect its removal.
  //
  // The mutant lives OUTSIDE the repository and is removed in the `finally`.
  {
    const MUT = path.join(FIX, "mutant")
    let mutOutcome = ""
    try {
      mkdirSync(MUT, { recursive: true })
      cpSync(path.join(root, "src"), path.join(MUT, "src"), { recursive: true })
      // The wasm grammars are ~131 MB; link rather than copy.
      for (const link of ["wasm", "node_modules"] as const) {
        const target = path.join(root, link)
        if (existsSync(target)) symlinkSync(target, path.join(MUT, link), "dir")
      }
      // The copy needs the REAL `imports` map, not a bare `type: module`: the indexer
      // imports `#db`, and a package.json without it fails the mutant probe with
      // ERR_PACKAGE_IMPORT_NOT_DEFINED before the guard is ever exercised — a harness
      // artefact that would read exactly like a gate that cannot fail.
      const realPkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
        imports?: Record<string, unknown>
      }
      writeFileSync(
        path.join(MUT, "package.json"),
        JSON.stringify({ name: "bb-declared-dialect-mutant", type: "module", imports: realPkg.imports ?? {} }) + "\n",
      )

      const GUARD = "const hasSyntaxErrors = rawSyntaxErrors && !declaredDialect"
      const mutantIndexerPath = path.join(MUT, "src", "ast", "parallel-indexer.ts")
      const mutantSrc = readFileSync(mutantIndexerPath, "utf8")
      if (!mutantSrc.includes(GUARD)) {
        mutOutcome = `ANCHOR MISSING: the pre-fix guard \`${GUARD}\` is not in parallel-indexer.ts, so the plant cannot land`
      } else {
        writeFileSync(mutantIndexerPath, mutantSrc.replace(GUARD, "const hasSyntaxErrors = rawSyntaxErrors"))

        const probe = path.join(MUT, "probe.mts")
        writeFileSync(probe, MUTANT_PROBE)
        const run = spawnSync("npx", ["tsx", probe], {
          cwd: root,
          encoding: "utf8",
          timeout: 180_000,
          env: {
            ...process.env,
            BB_W24_MUTANT_ROOT: MUT,
            BB_W24_MUTANT_PROJ: PROJ,
            BB_DATA_DIR: path.join(FIX, "mutant-data"),
            BB_NO_AUTO_REFRESH: "1",
            BB_EMBEDDING_DISABLED: "1",
          },
        })
        const out = `${run.stdout ?? ""}${run.stderr ?? ""}`
        const line = out.split("\n").find((l) => l.startsWith("MUTANT_RESULT ")) ?? ""
        let mut: any = null
        try { mut = JSON.parse(line.replace("MUTANT_RESULT ", "").trim()) } catch { /* reported below */ }
        if (!mut) {
          mutOutcome = `the mutant probe produced no MUTANT_RESULT (exit=${run.status}): ${out.slice(-400)}`
        } else if (mut.less_syntax_errors !== 1 || mut.sass_syntax_errors !== 1) {
          mutOutcome =
            `SURVIVED — with the pre-fix guard planted the copy reports less=${mut.less_syntax_errors} ` +
            `sass=${mut.sass_syntax_errors} (expected both 1). The declared-dialect guard is NOT load-bearing.`
        } else {
          mutOutcome = ""
          console.log(`        mutant payload: ${JSON.stringify(mut)} (pre-fix guard: both declared-dialect rows flagged)`)
        }
      }
    } catch (e) {
      mutOutcome = `the plant threw: ${(e as Error)?.message ?? String(e)}`
    } finally {
      rmSync(MUT, { recursive: true, force: true })
      rmSync(path.join(FIX, "mutant-data"), { recursive: true, force: true })
    }

    check(
      "MUTANT the gate goes RED when the declared-dialect guard is removed (the pre-fix code is CATCHABLE)",
      mutOutcome === "",
      mutOutcome,
    )
  }
} finally {
  rmSync(FIX, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} passed`)
console.log(failures === 0 ? "DECLARED DIALECT: PASS" : `DECLARED DIALECT: FAIL (${failures})`)
process.exit(failures === 0 ? 0 : 1)
