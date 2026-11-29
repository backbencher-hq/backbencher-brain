/**
 * SCALA SDJ-14 — RED PROOF for the `overrides` leaf fix.
 *
 * ## What this proves, and what it refuses to assume
 *
 * The claim under test: `overrides` targets that spell `Owner.member` resolve at 0, and the SAME edges
 * with the bare member name resolve. That is a claim about the GATE's key space, so it is measured
 * through the gate's own classifier (`classifyEdge` from `script/m14/incoming-rule.ts`) over a real
 * project's declaration table — not by grepping the analyzer for a template string.
 *
 * The RED half is mechanical and cannot be faked: a COPY of the analyzer is built with the pre-fix
 * spelling restored, both copies are run over the SAME corpus, and both edge sets are classified
 * against the SAME key space. The old spelling must read 0 resolved and the new one must read all
 * resolved, or this script exits non-zero and says which half failed.
 *
 * ## Why a copy rather than a git round-trip
 *
 * This checkout is SHARED with other lanes (`validation/m14/verification/FINAL-ROUND-JVM-SWIFT-2026-11-29.md`
 * §7). A proof that needs `git stash`/`git checkout` to reach its red state is a proof nobody may run
 * while another lane is writing. The copy is written under `validation/m14/tmp/` and deleted by this
 * script's own cleanup.
 *
 * ## Usage
 *
 *   npx tsx script/m14/tmp/scala-overrides-leaf-red-proof.ts
 *
 * Exit 0 = the fix is proven (red before, green after). Exit 1 = one half of the claim is false.
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs"
import { resolve, dirname } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const ANALYZER = resolve(ROOT, "src/ast/real-scala-analyzer.ts")
const WASM = resolve(ROOT, "wasm/tree-sitter-scala.wasm")
const TMP_DIR = resolve(ROOT, "validation/m14/tmp")
const RED_COPY = resolve(TMP_DIR, "scala-overrides-leaf-red-copy.ts")

// The pre-fix spelling, restated EXACTLY as the three emission sites had them.
const FIXED = "target: localEdgeName(s.name),"
const RED = "target: `${declaringInFile}.${s.name}`,"
const RED2 = "target: `${overrideParent}.${s.name}`,"

const src = readFileSync(ANALYZER, "utf8")
const fixedSites = src.split(FIXED).length - 1
if (fixedSites !== 3) {
  console.error(`REFUSED — expected 3 \`${FIXED}\` sites in the analyzer, found ${fixedSites}.`)
  console.error("This proof pins the THREE emission sites SDJ-14 changed. If the count moved, the")
  console.error("proof is measuring a different program and its red half would prove nothing.")
  process.exit(1)
}
// Restore the dotted spelling at all three sites; the two distinct pre-fix templates are
// distinguished by which guard they sit behind, and either one is a faithful revert for the
// purpose of the measurement (both spelled `Owner.member`).
// EACH SITE GETS ITS OWN ORIGINAL TEMPLATE BACK (site 2 spells `overrideParent`, 1 and 3 spell
// `declaringInFile`). A single blanket replacement would restore one template at all three sites,
// which measures a program that never existed — the red half must be the PRE-FIX program.
let red = src
let site = 0
red = red.replace(/target: localEdgeName\(s\.name\),?/g, () => {
  site++
  return site === 2 ? RED2 : RED
})
// THE COPY LIVES OUTSIDE src/ast (this checkout is shared, so no lane may leave a stray analyzer
// there), which means its RELATIVE imports no longer resolve. Rewrite them to absolute specifiers —
// the copy must import the SAME engine and the SAME override-context the real analyzer does, or the
// red half would be measuring a different program.
const absEngine = resolve(ROOT, "src/ast/engine").replace(/\.ts$/, "")
const absCtx = resolve(ROOT, "src/ast/override-context").replace(/\.ts$/, "")
red = red.replace(/"\.\/engine"/g, JSON.stringify(absEngine))
red = red.replace(/"\.\/override-context"/g, JSON.stringify(absCtx))

// ── build the corpus: one base and one implementation, plus a DECOY ─────────────────────────────
// The decoy is what makes this a measurement rather than a demo: `Other.handle` is declared in another
// project and must not be able to bind the row either before or after.
const corpus = resolve(TMP_DIR, "scala-overrides-leaf-corpus")
if (existsSync(corpus)) rmSync(corpus, { recursive: true, force: true })
for (const repo of ["repoA", "repoB"]) mkdirSync(resolve(corpus, repo, "src"), { recursive: true })
writeFileSync(resolve(corpus, "repoA/src/Base.scala"), "package probe\n\ntrait Base {\n  def handle(x: Int): Int\n}\n")
writeFileSync(resolve(corpus, "repoA/src/Impl.scala"), "package probe\n\nclass Impl extends Base {\n  override def handle(x: Int): Int = x\n}\n")
writeFileSync(resolve(corpus, "repoB/src/Other.scala"), "package other\n\nclass Other {\n  def handle(x: Int): Int = x\n}\n")

mkdirSync(TMP_DIR, { recursive: true })
writeFileSync(RED_COPY, red)

const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(ANALYZER)
const { RealScalaAnalyzer: RedScalaAnalyzer } = await import(RED_COPY)
const { classifyEdge } = await import(resolve(ROOT, "script/m14/incoming-rule"))

// No explicit init: `ASTEngine.parseFile` is the entry the fixture harness itself uses
// (`run-fixtures.ts:931-940`), and it lazily initialises the grammar registry exactly as production's
// pool-worker path does. Calling `init` here would be a fourth, unmeasured initialisation path.

type Decl = { name: string; kind: string; file: string }

/**
 * Run ONE analyzer class over ONE file, through the engine's real parse path so both halves see the
 * SAME tree (`parseTree` is `parseFile` minus the analyzer dispatch — the analyzer under test is then
 * the ONLY difference between the two runs, which is what makes this a red proof rather than two
 * unrelated programs).
 */
async function analyzeWith(AnalyzerClass: any, file: string): Promise<{ symbols: Decl[]; rels: any[] }> {
  const content = readFileSync(file, "utf8")
  const { tree } = await ASTEngine.parseTree(file, content)
  const a: any = new AnalyzerClass()
  const out = a.analyze(tree.rootNode, content, file)
  const symbols = (out.symbols ?? []).map((s: any) => ({ name: String(s.name), kind: String(s.kind), file }))
  return { symbols, rels: out.relationships ?? [] }
}

const files = ["repoA/src/Base.scala", "repoA/src/Impl.scala", "repoB/src/Other.scala"]
  .map((f) => resolve(corpus, f))

const decls: Decl[] = []
for (const f of files) decls.push(...(await analyzeWith(RealScalaAnalyzer, f)).symbols)

// The PROJECT's key space — repoA is the project the overriding declaration lives in.
const declCount = new Map<string, number>()
const kinds = new Map<string, Set<string>>()
for (const d of decls) {
  if (!d.file.includes("/repoA/")) continue
  declCount.set(d.name, (declCount.get(d.name) ?? 0) + 1)
  let ks = kinds.get(d.name)
  if (!ks) kinds.set(d.name, (ks = new Set()))
  ks.add(d.kind)
  // the qualified spelling, exactly as the gate's countKey aliases it
  const q = `${d.file.slice(d.file.lastIndexOf("repoA/") + 6).replace(/\/src\//, ".").replace(/\.scala$/, "")}.${d.name}`
  declCount.set(q, (declCount.get(q) ?? 0) + 1)
}

async function overridesOf(AnalyzerClass: any): Promise<Array<{ source: string; target: string }>> {
  const { rels } = await analyzeWith(AnalyzerClass, files[1]!)
  return rels
    .filter((r: any) => r.type === "overrides")
    .map((r: any) => ({ source: String(r.source), target: String(r.target) }))
}

const verdict = (rows: Array<{ source: string; target: string }>) =>
  rows.map((r) => {
    const c = classifyEdge(declCount, kinds, r.target, null, undefined, false, true)
    return { ...r, outcome: c.outcome }
  })

const after = verdict(await overridesOf(RealScalaAnalyzer))
const before = verdict(await overridesOf(RedScalaAnalyzer))

const fmt = (rows: ReturnType<typeof verdict>): string =>
  rows.length === 0
    ? "    (no overrides row published)"
    : rows.map((r) => `    ${r.source} -> ${r.target.padEnd(14)} ${r.outcome}`).join("\n")

console.log("SCALA SDJ-14 — `overrides` leaf proof")
console.log(`  analyzer: ${ANALYZER}`)
console.log(`  corpus  : ${corpus} (repoA is the project scope; repoB declares the decoy \`handle\`)`)
console.log("")
console.log("  BEFORE (dotted `Owner.member`, the pre-fix spelling):")
console.log(fmt(before))
console.log("  AFTER  (bare member name + metadata.declaringType):")
console.log(fmt(after))
console.log("")

const beforeResolved = before.filter((r) => r.outcome === "resolved").length
const afterResolved = after.filter((r) => r.outcome === "resolved").length
let ok = true
if (before.length === 0 || after.length === 0) {
  console.error("FAIL — no overrides row was published by one of the two analyzers; nothing was measured.")
  ok = false
} else if (beforeResolved !== 0) {
  console.error(`FAIL — the RED half did not fire: ${beforeResolved} of ${before.length} dotted rows resolved, so the fix's premise (dotted targets do not bind) is FALSE.`)
  ok = false
} else if (afterResolved !== after.length) {
  console.error(`FAIL — the GREEN half did not fire: ${afterResolved} of ${after.length} bare rows resolved.`)
  ok = false
} else {
  console.log(`PASS — dotted ${beforeResolved}/${before.length} resolved  ->  bare ${afterResolved}/${after.length} resolved`)
}

rmSync(RED_COPY, { force: true })
rmSync(corpus, { recursive: true, force: true })
process.exit(ok ? 0 : 1)
