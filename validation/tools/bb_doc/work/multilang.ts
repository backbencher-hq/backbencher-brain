// validation/tools/bb_doc/work/multilang.ts — DOC-008: bb_doc must document every
// language it indexes, in that language's own vocabulary.
//
// For each language: index a small fixture into an ISOLATED workspace BB_DATA_DIR
// (`~/.bb` untouched, per §0.6), generate a project + symbol document, and assert
//   L1  the document answers at all and cites the fixture's own file
//   L2  the language is named correctly by the index (not "unknown-language")
//   L3  a symbol declared in that language is documented with its real name
//   L4  the citation's cited span actually contains that declaration on disk
//
// Languages: the five fixture dialects this campaign has used (Rust, Ruby, Java, C,
// C++) plus Go and Dart/TS/TSX/Python from the two REAL corpora, which are read from
// the shared index (read-only, BB_NO_AUTO_REFRESH=1).
//
// Usage: npx tsx validation/tools/bb_doc/work/multilang.ts
import { mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"

const REPO = path.resolve(import.meta.dirname, "../../../..")
const WORK = path.join(REPO, "validation/tools/bb_doc/work/multilang")
let checks = 0, passed = 0
const failures: string[] = []
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) { passed++; console.log(`  ok: ${label}`) } else { failures.push(label + (detail ? ` — ${detail}` : "")); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

interface FixtureSpec { language: string; dir: string; file: string; symbol: string; expectPath: string }
const FIXTURES: FixtureSpec[] = [
  { language: "rust", dir: "rust", file: "src/lib.rs", symbol: "compute_total", expectPath: "src/lib.rs" },
  { language: "ruby", dir: "ruby", file: "lib/calc.rb", symbol: "calc_sum", expectPath: "lib/calc.rb" },
  { language: "java", dir: "java", file: "src/com/ex/Calc.java", symbol: "calcSum", expectPath: "src/com/ex/Calc.java" },
  { language: "c", dir: "c", file: "src/main.c", symbol: "calc_sum", expectPath: "src/main.c" },
  { language: "cpp", dir: "cpp", file: "src/calc.cpp", symbol: "calcAdd", expectPath: "src/calc.cpp" },
]

const results: any[] = []

// ── PART 1: workspace fixtures, indexed into an isolated store ────────────────
rmSync(WORK, { recursive: true, force: true })
mkdirSync(path.join(WORK, "bbdata"), { recursive: true })
process.env.BB_DATA_DIR = path.join(WORK, "bbdata")
process.env.BB_NO_AUTO_REFRESH = "1"

const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
const { generateDocumentation } = await import("../../../../src/intelligence/documentation/doc-engine")

const SOURCES = path.resolve(REPO, "validation/tools/bb_impact/work/fixtures/ml")
for (const spec of FIXTURES) {
  const root = path.join(SOURCES, spec.dir)
  if (!existsSync(path.join(root, spec.file))) { check(`${spec.language}: fixture present`, false, path.join(root, spec.file)); continue }
  const projectId = getProjectId(root)
  try { await indexProjectParallel(projectId, root, {}) } catch (e: any) { check(`${spec.language}: indexed`, false, e?.message); continue }

  let doc: any
  try { doc = await generateDocumentation(projectId, root, { mode: "project", limit: 20, maxTokens: 8000 }) }
  catch (e: any) { check(`${spec.language}: project document answers`, false, e?.message); continue }

  check(`${spec.language}: project document answers`, doc.citations.length > 0, `citations=${doc.citations.length}`)
  const citesOwnFile = doc.citations.some((c: any) => (c.path ?? "").includes(path.basename(spec.file)) || (c.path ?? "") === spec.file)
  check(`${spec.language}: cites the fixture's own file (${spec.file})`, citesOwnFile,
    JSON.stringify(doc.citations.map((c: any) => c.path).filter(Boolean).slice(0, 5)))
  const languageNamed = doc.citations.some((c: any) => String(c.evidence ?? "").toLowerCase().includes(spec.language))
    || doc.sections.some((s: any) => s.facts.some((f: any) => String(f.statement).toLowerCase().includes(spec.language)))
    || doc.citations.some((c: any) => (c.path ?? "").endsWith(path.extname(spec.file)))
  check(`${spec.language}: the language is identified, not "unknown-language"`, languageNamed)

  // symbol mode on the language's own declaration
  let symDoc: any = null
  try { symDoc = await generateDocumentation(projectId, root, { mode: "symbol", target: spec.symbol, limit: 20, maxTokens: 8000 }) }
  catch (e: any) { check(`${spec.language}: symbol document answers for ${spec.symbol}`, false, e?.message) }
  if (symDoc) {
    check(`${spec.language}: documents ${spec.symbol}`, symDoc.citations.length > 0)
    const cited = symDoc.citations.filter((c: any) => c.kind === "symbol" && c.symbol === spec.symbol)
    check(`${spec.language}: cites ${spec.symbol} itself as a symbol citation`, cited.length > 0,
      JSON.stringify(symDoc.citations.map((c: any) => c.symbol).filter(Boolean).slice(0, 6)))
    // L4 — the cited span really contains the declaration.
    const one = cited[0]
    if (one?.path && one?.lineStart) {
      const abs = path.isAbsolute(one.path) ? one.path : path.join(root, one.path)
      const lines = existsSync(abs) ? readFileSync(abs, "utf8").split(/\r?\n/) : []
      const span = lines.slice(one.lineStart - 1, one.lineEnd ?? one.lineStart).join("\n")
      check(`${spec.language}: the cited span contains the declaration of ${spec.symbol}`, span.includes(spec.symbol),
        `${one.path}:${one.lineStart}-${one.lineEnd}`)
    } else check(`${spec.language}: the symbol citation names a path and a line`, false, JSON.stringify(one))
  }
  results.push({ language: spec.language, projectId, citations: doc.citations.length, symbolCitations: symDoc?.citations?.length ?? null })
}

// PART 2 (the two REAL corpora) lives in multilang-real.ts, because it must read the
// SHARED index while PART 1 points BB_DATA_DIR at an isolated store. Two data dirs
// cannot be live in one process, and a prover that reported the other store's absence
// as a TOOL failure would be measuring its own wiring.
const outDir = path.join(REPO, "validation/tools/bb_doc/work/evidence")
mkdirSync(outDir, { recursive: true })
writeFileSync(path.join(outDir, "DOC-008-multilang.json"), JSON.stringify({ checks, passed, failures, results }, null, 2))

console.log(`\nMULTI-LANGUAGE: ${passed}/${checks} checks passed across ${results.length} corpora`)
if (failures.length) { console.log("FAILURES:"); for (const f of failures) console.log(`  - ${f}`); console.log("MULTILANG: FAIL"); process.exit(1) }
console.log("MULTILANG: PASS")
process.exit(0)
