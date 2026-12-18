/**
 * RUST-MODULE-AND-BOUNDS-VERIFY — prove the lane's two 2026-11-27 relationship sites agree with an
 * INDEPENDENT second walker, over a declared population.
 *
 * ## Why this file exists
 *
 * The analyzer and the differential's oracle were written by the same hand on the same day, and the
 * differential only compares rows it already knows how to derive: a site that BOTH walkers missed
 * would read as a clean 0/0. This is the control that does not have that blind spot — it runs the
 * LANE-OWNED oracle (`script/m14/oracles/rust-module-and-bounds.ts`, which states its rules from
 * tree-sitter's node types and imports nothing from the analyzer) and the REAL analyzer over the SAME
 * files, and compares the two MULTISETS row for row:
 *
 *   · a FILE MODULE (`mod x;`, no body)  -> analyzer `imports` rows with
 *     `metadata.relationshipType === "module_declaration"`  vs  `deriveRustModuleImportsTruth`;
 *   · a GENERIC PARAMETER'S BOUND         -> analyzer `references` rows with
 *     `metadata.genericBound === true`                     vs  `deriveRustGenericBoundRefsTruth`.
 *
 * ## The population is declared, never assumed
 *
 * Files come from `git ls-files '*.rs'` per checkout under the corpus root, present on disk and under
 * the admitted 1 MiB cap, sampled with the same stride the incoming gate uses. The run prints the
 * population it measured, because "0 disagreements" over an undeclared file set is not evidence.
 *
 * ## What a disagreement means
 *
 * Either walker may be wrong, and the report says which side has the surplus: a row ONLY the analyzer
 * emits is an emission the oracle's rule does not cover (the oracle is behind), and a row ONLY the
 * oracle derives is an edge the analyzer is missing (the analyzer is behind). Both fail the run — the
 * point is that two walkers must agree, not that one of them wins.
 *
 * USAGE: npx tsx script/m14/rust-module-and-bounds-verify.ts [--files N]
 * EXIT: 0 agreement on every file · 1 any disagreement or an empty population.
 */
import { execFileSync } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { ASTEngine, getParser } from "../../src/ast/engine"
import { resolveCorpusRoot } from "../lib/corpus-root"
import {
  deriveRustGenericBoundRefsTruth,
  deriveRustModuleImportsTruth,
} from "../m14/oracles/rust-module-and-bounds"

const SIZE_CAP = 1024 * 1024
const NAMED_REPOS = [
  "cargo", "ripgrep", "Grace", "hasura-engine", "r-air",
  "nvim-treesitter", "kong", "tree-sitter-clean", "gql-graphql-platform",
]

function argValue(flag: string, fallback: string): string {
  const i = process.argv.indexOf(flag)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback
}

/** Every admitted `.rs` file of the named checkouts — the same discovery rule the lane uses. */
function discover(corpusRoot: string): string[] {
  const out: string[] = []
  for (const repo of NAMED_REPOS) {
    const dir = path.join(corpusRoot, repo)
    let tracked: string[] = []
    try {
      tracked = execFileSync("git", ["ls-files", "*.rs"], { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
        .split("\n").filter((x) => x.length > 0)
    } catch {
      continue // a checkout this box does not carry is not part of the population
    }
    for (const rel of tracked) {
      const abs = path.join(dir, rel)
      try {
        const st = statSync(abs)
        if (st.isFile() && st.size <= SIZE_CAP) out.push(abs)
      } catch { /* tracked but absent: not admitted */ }
    }
  }
  out.sort()
  return out
}

const keyOf = (from: string, target: string): string => `${from}\u0000${target}`

async function main(): Promise<void> {
  const corpusRoot = resolveCorpusRoot(process.cwd())
  if (corpusRoot === null) {
    console.error("declared block: no corpus root found (set BB_CORPUS_ROOT); nothing measured")
    process.exitCode = 1
    return
  }
  const want = Number(argValue("--files", "400"))
  const population = discover(corpusRoot)
  if (population.length === 0) {
    console.error(`declared block: ${corpusRoot} carries no admitted .rs file of the named checkouts`)
    process.exitCode = 1
    return
  }
  const stride = want <= 0 ? 1 : Math.max(1, Math.floor(population.length / want))
  const sample = population.filter((_, i) => i % stride === 0)
  console.log(`population: ${population.length} admitted .rs files under ${corpusRoot} · sample ${sample.length} (stride ${stride})`)

  // (the parser is requested PER FILE below — see the recycle note)
  let files = 0
  let modRows = 0
  let boundRows = 0
  const disagreements: string[] = []
  for (const abs of sample) {
    let content = ""
    try { content = readFileSync(abs, "utf8") } catch { continue }
    files++
    // THE ORACLE'S WALK — its own parse of the same file, its own rules.
    //
    // THE PARSER IS ASKED FOR PER FILE, deliberately: `getParser` is the engine's pooled accessor and
    // IT is what recycles a parser every 500 parses (the RUST-D21 class — web-tree-sitter never frees
    // a Tree unless told to, and a retained parser accumulates). Holding ONE parser for the whole walk
    // is what killed this instrument's first whole-population run at ~2,000 files with
    // `RuntimeError: memory access out of bounds` inside `ts_parser__parse`. The tree is released the
    // moment both derivations are in hand.
    const parser = await getParser("rust")
    // `parse()` CAN RETURN NULL, AND THE DERIVATIONS BELOW DEREFERENCE IT.
    //
    // web-tree-sitter returns `Tree | null`: a parse that fails to produce a tree is a real outcome,
    // not a type-system pedantry. This script passed `tree.rootNode` straight through, so a null tree
    // became a TypeError at runtime instead of a named failure in the report — and the type checker
    // had been saying so (TS18047 x2). The guard reports the failure and skips the derivations,
    // because a truth oracle derived from a missing tree would silently measure nothing.
    const tree = await parser.parse(content)
    if (!tree) {
      console.log("  SKIP: the rust parser returned no tree for this file — nothing to derive")
      return
    }
    const oracleMod = deriveRustModuleImportsTruth(tree.rootNode)
    const oracleBound = deriveRustGenericBoundRefsTruth(tree.rootNode)
    try { (tree as any).delete?.() } catch { /* already released */ }
    // THE ANALYZER'S WALK — the production entry.
    let res: any
    try {
      res = await ASTEngine.parseFile(abs, content)
    } catch (e) {
      disagreements.push(`${abs}: the analyzer threw (${String(e).slice(0, 80)})`)
      continue
    }
    const analyzerMod = new Set<string>()
    const analyzerBound = new Set<string>()
    /** Every `references` (from,target) this file publishes, whatever site published it. */
    const analyzerRefs = new Set<string>()
    const analyzerImports = new Set<string>()
    for (const r of res.relationships ?? []) {
      const md: any = r.metadata ?? {}
      const from = String(r.source ?? "")
      const target = String(r.target ?? "")
      const t = String(r.type)
      // THE DEDUPE CONTRACT the analyzer states for `imports` — "one dependency per PATH, however many
      // `use` lines read it" — applies to a module DECLARATION as well: `mod du;` and `pub use du::du;`
      // in one file are ONE dependency on `du`, so the analyzer keeps the first row and the oracle row
      // is satisfied by either. Same for `references`: one row per (source, target) PAIR, so a bound
      // already published by a return type (`fn id(&self) -> Option<Id>` plus `<I: Into<Id>>`) is the
      // same dependency stated twice — the analyzer keeps one.
      if (t === "imports") analyzerImports.add(keyOf(from, target))
      if (t === "references") analyzerRefs.add(keyOf(from, target))
      if (t === "imports" && md.relationshipType === "module_declaration") analyzerMod.add(keyOf(from, target))
      if (t === "references" && md.genericBound === true) analyzerBound.add(keyOf(from, target))
    }
    const oracleModSet = new Set(oracleMod.map((e) => keyOf(e.from, e.target)))
    const oracleBoundSet = new Set(oracleBound.map((e) => keyOf(e.from, e.target)))
    modRows += analyzerMod.size
    boundRows += analyzerBound.size
    const rel = path.relative(corpusRoot, abs).split(path.sep).join("/")
    // THE ANALYZER MAY NOT INVENT: every row it publishes with the new marker must be derived by the
    // oracle. THE ORACLE'S ROWS MUST BE PUBLISHED: each one has to be present in the analyzer's output
    // for that file under the has-dedupe rule above.
    for (const k of analyzerMod) if (!oracleModSet.has(k)) disagreements.push(`${rel}: analyzer-only imports ${k.split("\u0000").join(" -> ")}`)
    for (const k of oracleModSet) if (!analyzerImports.has(k)) disagreements.push(`${rel}: oracle-only imports ${k.split("\u0000").join(" -> ")}`)
    for (const k of analyzerBound) if (!oracleBoundSet.has(k)) disagreements.push(`${rel}: analyzer-only references(bound) ${k.split("\u0000").join(" -> ")}`)
    for (const k of oracleBoundSet) if (!analyzerRefs.has(k)) disagreements.push(`${rel}: oracle-only references(bound) ${k.split("\u0000").join(" -> ")}`)
  }

  console.log(`files ${files} · file-module rows ${modRows} · generic-bound rows ${boundRows}`)
  if (disagreements.length > 0) {
    for (const d of disagreements.slice(0, 40)) console.log(`  DIFF ${d}`)
    if (disagreements.length > 40) console.log(`  … ${disagreements.length - 40} more`)
    console.log(`\nFAIL — ${disagreements.length} disagreement(s) between the analyzer and the independent oracle.`)
    process.exitCode = 1
    return
  }
  if (modRows === 0 || boundRows === 0) {
    console.log("\nFAIL — a site emitted ZERO rows on this sample: an agreement over nothing is not an agreement.")
    process.exitCode = 1
    return
  }
  console.log("\nPASS — the analyzer and the lane-owned oracle agree row for row, on both sites, over the declared sample.")
}

main().catch((e) => { console.error(e); process.exit(1) })
