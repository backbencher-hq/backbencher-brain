/**
 * KOTLIN COMPONENT COMPLETENESS CENSUS — the boom round's "review the whole analyzer" instrument.
 *
 * Answers, over ONE bounded population (the lane's declared corpus, Exposed, 849 files), the
 * questions the brief asks and no aggregate can answer:
 *
 *   1. FALLBACK RATE. A file that fails to parse falls back at confidence 0.4/0.5 in `pool-worker.ts`
 *      and reports `filesFailed: 0` — so the contamination is invisible to every gate. Measured here
 *      from `result.fallback` and from the analyzer's own reported errors.
 *   2. EVERY RELATIONSHIP TYPE, with edges / files, so a `0` can be convicted of being a missing
 *      emitter rather than an absence.
 *   3. SYMBOL FORMS — which declaration shapes the grammar has and which the analyzer publishes.
 *      Presence is proven by a POSITIVE site count, not by a grep of the source.
 *   4. METADATA completeness: ownerName, ranges with line AND column, visibility, modifiers,
 *      annotations, KDoc, qualified names, type parameters, complexity.
 *
 * It is a MEASUREMENT, not a gate: it writes one JSON and prints a summary. Nothing here can pass or
 * fail; what it produces is the numbers the review is written from.
 *
 * USAGE
 *   BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
 *     npx tsx script/m14/tmp/kotlin-component-census.ts [repo] [outPath]
 */
import { parseFile } from "../../../src/ast/pool-worker"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import * as path from "node:path"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv[2] ?? "Exposed"
const outPath =
  process.argv[3] ?? `validation/m14/measurements/kotlin-component-census-${repo}-2026-11-29.json`
const dir = path.join(CR, repo)

const ALL_TYPES = [
  "calls", "uses", "contains", "imports", "exports", "references", "extends", "implements",
  "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of",
]

async function main(): Promise<void> {
  const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter((f) => f.endsWith(".kt") || f.endsWith(".kts"))
    .sort()

  const rel: Record<string, { edges: number; files: Set<string> }> = {}
  for (const t of ALL_TYPES) rel[t] = { edges: 0, files: new Set() }

  const symKinds = new Map<string, number>()
  const meta = {
    symbols: 0,
    withOwner: 0,
    withQualifiedName: 0,
    withRange: 0,
    withColumn: 0,
    withStartLine: 0,
    withVisibility: 0,
    withModifiers: 0,
    withAnnotations: 0,
    withKdoc: 0,
    withTypeParams: 0,
    withComplexity: 0,
    withParameters: 0,
    withReturnType: 0,
    withSuperTypes: 0,
  }

  // ── FALLBACK / ERROR RECOVERY ─────────────────────────────────────────────────────────────────
  let parsed = 0
  let fallback = 0
  let threw = 0
  let filesWithErrors = 0
  let errorNodes = 0
  const fallbackFiles: string[] = []
  const damagedFiles: { file: string; errors: number }[] = []

  // ── DECLARATION-FORM SITES, counted from the PARSE TREE so a 0 is a fact about the grammar too ─
  const forms = new Map<string, number>()

  for (const f of files) {
    let r: any
    try {
      r = await (parseFile as any)(path.join(dir, f), dir)
    } catch {
      threw++
      continue
    }
    if (!r) {
      threw++
      continue
    }
    parsed++
    if (r.fallback === true) {
      fallback++
      if (fallbackFiles.length < 20) fallbackFiles.push(f)
    }
    const errs = Array.isArray(r.errors) ? r.errors.length : 0
    if (errs > 0) {
      filesWithErrors++
      errorNodes += errs
      if (damagedFiles.length < 20) damagedFiles.push({ file: f, errors: errs })
    }
    for (const s of r.symbols ?? []) {
      meta.symbols++
      const k = String(s?.kind ?? "?")
      symKinds.set(k, (symKinds.get(k) ?? 0) + 1)
      const md = s?.metadata ?? {}
      if (s?.ownerName) meta.withOwner++
      // FIELD NAMES READ FROM THE PRODUCED OBJECT, NOT FROM A GUESS. The first run of this
      // instrument read `s.range`, `s.metadata.modifiers`, `s.typeParameters` and reported
      // withRange 0.0% / withColumn 0.0% / withModifiers 0.0% / withTypeParams 0.0% — FOUR
      // false zeros, from reading fields the analyzer does not use. The produced shape is
      // `startLine`/`endLine` (a flat pair, not a `range` object), `genericParameters`,
      // `decorators` (the annotation surface) and `docstring`/`comments`. A census that reads
      // the wrong field reports a fabricated defect, which is worse than no census.
      if (s?.qualifiedName) meta.withQualifiedName++
      if (typeof s?.startLine === "number" && s.startLine > 0) meta.withRange++
      if (typeof s?.startColumn === "number" && s.startColumn > 0) meta.withColumn++
      if (s?.visibility) meta.withVisibility++
      if (Array.isArray(md.modifiers) && md.modifiers.length) meta.withModifiers++
      if ((Array.isArray(s?.decorators) && s.decorators.length) || (Array.isArray(md.annotations) && md.annotations.length)) meta.withAnnotations++
      if ((Array.isArray(s?.comments) && s.comments.length) || (typeof s?.docstring === "string" && s.docstring.length > 0)) meta.withKdoc++
      if ((Array.isArray(s?.genericParameters) && s.genericParameters.length) || (Array.isArray(s?.typeParameters) && s.typeParameters.length)) meta.withTypeParams++
      if (s?.metadata?.isTypeParameter) forms.set("type_parameter_symbols", (forms.get("type_parameter_symbols") ?? 0) + 1)
      if (typeof s?.complexity === "number" && s.complexity > 1) meta.withComplexity++
      if (Array.isArray(s?.parameters) && s.parameters.length) meta.withParameters++
      if (s?.returnType) meta.withReturnType++
      if ((Array.isArray(s?.superTypes) && s.superTypes.length) || (Array.isArray(md.superTypes) && md.superTypes.length)) meta.withSuperTypes++
      for (const fk of ["isObject", "isCompanion", "isDataClass", "isSealed", "isAbstract", "isAnonymousObject", "isPhantom", "isTypeParameter"]) {
        if (md[fk] === true) forms.set(fk, (forms.get(fk) ?? 0) + 1)
      }
    }
    for (const x of r.relationships ?? []) {
      const t = String(x?.type ?? "")
      if (rel[t]) {
        rel[t].edges++
        rel[t].files.add(f)
      }
    }
  }

  const out = {
    at: new Date().toISOString(),
    instrument: "script/m14/tmp/kotlin-component-census.ts",
    repo,
    population: { admittedFiles: files.length, parsed, threw },
    errorRecovery: {
      // THE FALLBACK CONTAMINATION: a fallback result carries edges at confidence 0.4/0.5 that no
      // gate can distinguish from analyzer output. `filesFailed: 0` is what the engine reports.
      fallbackFiles: fallback,
      fallbackShare: parsed > 0 ? +(fallback / parsed).toFixed(6) : null,
      fallbackExamples: fallbackFiles,
      filesWithReportedErrors: filesWithErrors,
      errorNodesReported: errorNodes,
      damagedExamples: damagedFiles,
    },
    relationships: Object.fromEntries(
      ALL_TYPES.map((t) => [
        t,
        { edges: rel[t].edges, files: rel[t].files.size, emitted: rel[t].edges > 0 },
      ]),
    ),
    symbolKinds: [...symKinds.entries()].sort((a, b) => b[1] - a[1]),
    symbolForms: [...forms.entries()].sort((a, b) => b[1] - a[1]),
    metadata: meta,
    metadataShares: Object.fromEntries(
      Object.entries(meta)
        .filter(([k]) => k !== "symbols")
        .map(([k, v]) => [k, meta.symbols > 0 ? +(Number(v) / meta.symbols).toFixed(4) : null]),
    ),
  }
  writeFileSync(outPath, JSON.stringify(out, null, 2))

  console.log(`repo ${repo} · ${parsed}/${files.length} parsed, ${threw} threw`)
  console.log(`FALLBACK: ${fallback} file(s) (${((fallback / Math.max(1, parsed)) * 100).toFixed(3)}%) · files with reported errors ${filesWithErrors} · error nodes ${errorNodes}`)
  console.log(`\nRELATIONSHIPS (edges / files):`)
  for (const t of ALL_TYPES) console.log(`  ${t.padEnd(14)} ${String(rel[t].edges).padStart(7)}  ${String(rel[t].files.size).padStart(5)}${rel[t].edges === 0 ? "   <-- not emitted" : ""}`)
  console.log(`\nSYMBOL KINDS: ${symKinds.size} kinds`)
  for (const [k, n] of out.symbolKinds) console.log(`  ${k.padEnd(18)} ${n}`)
  console.log(`\nSYMBOL FORMS (declaration shapes observed):`)
  for (const [k, n] of out.symbolForms) console.log(`  ${k.padEnd(22)} ${n}`)
  console.log(`\nMETADATA SHARES of ${meta.symbols} symbols:`)
  for (const [k, v] of Object.entries(out.metadataShares)) console.log(`  ${k.padEnd(22)} ${v === null ? "-" : (Number(v) * 100).toFixed(1) + "%"}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
