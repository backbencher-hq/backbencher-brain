/**
 * BASH LANE — THE `source` EXTERNALITY CENSUS, MEASURED BEFORE AND AFTER.
 *
 * WHY THIS EXISTS. The store decides whether an import row is external, and it prefers the
 * ANALYZER's declaration when one exists (`pool-worker.ts`: "the analyzer's OWN classification
 * wins over the bare-specifier shape rule"). This lane declared NOTHING for a `source`, so every
 * bash import fell through to that shape rule — a js/ts idiom that reads "a specifier starting
 * with neither `.` nor `/` is a package".
 *
 * That idiom is wrong for shell in BOTH directions. This probe counts both, over a real corpus,
 * so the claim is measured rather than argued:
 *
 *   FALSE-EXTERNAL  `source helpers.bash` / `source defaults.sh` name files sitting beside the
 *                   script. The heuristic reads them as bare package specifiers and stores
 *                   `is_external = 1`, so the file-dependency engine treats a project-owned file
 *                   as a dependency the project does not have.
 *   FALSE-INTERNAL  `source /etc/profile` starts with `/`, so the heuristic calls it INTERNAL —
 *                   the one case where "names a project file" is provably false.
 *
 * The probe is READ-ONLY: it parses a corpus and counts. It writes nothing and touches no store.
 *
 * Usage: npx tsx src/ast/bash-source-import-census.ts <corpus-dir> [--json]
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative, basename } from "node:path"
import { RealBashAnalyzer } from "./real-bash-analyzer.js"
import { getParser } from "./engine.js"

const ARGS = process.argv.slice(2)
const JSON_MODE = ARGS.includes("--json")
const ROOT = ARGS.find((a) => !a.startsWith("--"))
if (!ROOT) {
  console.error("usage: npx tsx src/ast/bash-source-import-census.ts <corpus-dir> [--json]")
  process.exit(2)
}

/** The js/ts shape rule the store applies when an analyzer declares nothing. */
const heuristicExternal = (spec: string): boolean => !spec.startsWith(".") && !spec.startsWith("/")

/** Collect shell files under a directory. */
function collect(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const e of entries) {
    if (e === "node_modules" || e === ".git" || e === "vendor") continue
    const p = join(dir, e)
    let st: ReturnType<typeof statSync>
    try {
      st = statSync(p)
    } catch {
      continue
    }
    if (st.isDirectory()) collect(p, out)
    else if (/\.(sh|bash|zsh)$/.test(e)) out.push(p)
  }
  return out
}

const files = collect(ROOT)
const parser: any = await getParser("bash")

// Every basename in the corpus, so "this operand names a file the project owns" is checkable.
const corpusBasenames = new Set(files.map((f) => basename(f)))

interface Row {
  from: string
  module: string
  dynamic: boolean
  declared: boolean | undefined
  heuristic: boolean
  /** the operand is a bare/relative name that a corpus file actually carries */
  namesCorpusFile: boolean
}

const rows: Row[] = []
let parsed = 0
let failed = 0

for (const abs of files) {
  let code = ""
  try {
    code = readFileSync(abs, "utf8")
  } catch {
    failed++
    continue
  }
  let result: any
  try {
    result = new RealBashAnalyzer().analyze(parser.parse(code).rootNode, code, relative(ROOT, abs))
    parsed++
  } catch {
    failed++
    continue
  }
  for (const imp of result.imports ?? []) {
    const md: Record<string, any> = imp.metadata ?? {}
    if (md.isSourceImport !== true) continue
    const mod = String(imp.module ?? "")
    rows.push({
      from: relative(ROOT, abs),
      module: mod,
      dynamic: md.resolution === "dynamic",
      declared: typeof md.isExternal === "boolean" ? md.isExternal : undefined,
      heuristic: heuristicExternal(mod),
      namesCorpusFile: corpusBasenames.has(basename(mod)),
    })
  }
}

/**
 * The two defect directions, counted exactly the way the store would store them.
 *
 * A row's STORED externality is `declared` when the analyzer published one, else `heuristic`.
 */
const falseExternal = rows.filter((r) => (r.declared ?? r.heuristic) === true && r.namesCorpusFile && !r.module.startsWith("/"))
const falseInternal = rows.filter((r) => (r.declared ?? r.heuristic) === false && r.module.startsWith("/"))
const declaredRows = rows.filter((r) => r.declared !== undefined)
const fellThrough = rows.filter((r) => r.declared === undefined)

const report = {
  corpus: ROOT,
  totals: {
    shellFiles: files.length,
    parsed,
    failed,
    sourceImports: rows.length,
    /** rows where the analyzer declared externality at all */
    analyzerDeclared: declaredRows.length,
    /** rows that fell through to the js/ts shape rule — the defect's surface */
    fellThroughToHeuristic: fellThrough.length,
    falseExternal: falseExternal.length,
    falseInternal: falseInternal.length,
  },
  falseExternalSample: falseExternal.slice(0, 12).map((r) => ({ from: r.from, module: r.module })),
  falseInternalSample: falseInternal.slice(0, 12).map((r) => ({ from: r.from, module: r.module })),
  dynamicOperands: rows.filter((r) => r.dynamic).length,
}

if (JSON_MODE) {
  console.log(JSON.stringify(report, null, 1))
} else {
  const t = report.totals
  console.log(`corpus: ${t.shellFiles} shell files · parsed ${t.parsed} · failed ${t.failed}`)
  console.log(`source/. imports: ${t.sourceImports}`)
  console.log(`  analyzer DECLARED externality : ${t.analyzerDeclared}`)
  console.log(`  fell through to js/ts shape rule: ${t.fellThroughToHeuristic}`)
  console.log()
  console.log(`  FALSE-EXTERNAL (names a corpus file, stored external): ${t.falseExternal}`)
  for (const s of report.falseExternalSample) console.log(`      ${s.module.padEnd(34)} from ${s.from}`)
  console.log(`  FALSE-INTERNAL (absolute path, stored internal)      : ${t.falseInternal}`)
  for (const s of report.falseInternalSample) console.log(`      ${s.module.padEnd(34)} from ${s.from}`)
  console.log()
  console.log(`  dynamic (run-time built) operands: ${report.dynamicOperands}`)
}
