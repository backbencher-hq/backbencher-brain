// S2-30 FALSIFIER — the solidity lane must publish the external claim in the spelling the STORE reads.
//
// THE DEFECT THIS PINS. The store's `target_basis` generated column (src/brain/schema-ddl.ts:139) tests
// exactly `json_extract(metadata, '$.isExternalTarget')`. This analyzer used to write only
// `externalTarget`, so rows it had already classified external landed in `unresolved` and were counted
// as GAP. MEASURED: 1,086 GAP rows in the solidity store, 1,033 of them (95%) carrying this spelling
// mismatch. A reader cannot hear a claim written in a key it does not test.
//
// WHY IN-PROCESS AND NOT AGAINST A STORE. The check must run on the CURRENT analyzer source, and
// building a store is forbidden here (never run `bb index`). So this drives `RealSolidityAnalyzer`
// directly over the corpus and inspects the ParseResult it returns — the same emit path the indexer
// consumes, with no store in between and nothing to go stale.
//
// THREE CHECKS, EACH ABLE TO FAIL ON ITS OWN:
//   (a) MIRROR      every row carrying `externalTarget` ALSO carries `isExternalTarget`.
//   (b) COVERAGE    the mirrored flag appears on MORE THAN ONE relationship type. R5: a fix at one of
//                   N write sites is not a fix. There are two sites in the analyzer (the
//                   unresolved-inheritance metadata and the `calleeKind === "external"` call path),
//                   and a chokepoint that missed one of them would show up here as a single type.
//   (c) PRESERVED   no row LOST `externalTarget`. The mirror must not be a rename: the proposal's
//                   option A (teach the store both keys) has to remain available, and any resident
//                   reader of the old key must keep working.
//
// NON-VACUITY. (a) and (b) are only meaningful if `externalTarget` rows actually occurred, so the run
// FAILS if none did — a green result from an empty population is the failure this gate exists to refuse.
//
// EXIT 0 = all three hold. EXIT 1 = a real defect (or a vacuous run).
//
//   npx tsx validation/second-lanes/solidity/verify-external-flag.ts
//   BB_CORPUS_ROOT=<path> overrides the corpus location.

import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = process.cwd()
const CORPUS = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"
const repoDir = path.join(CORPUS, "solidity")
const MAX_FILES = Number(process.env.BB_SOLIDITY_MAX_FILES ?? "120")

const fail: string[] = []
const check = (ok: boolean, label: string, detail: string): void => {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${label} — ${detail}`)
  if (!ok) fail.push(label)
}

if (!fs.existsSync(repoDir)) {
  console.error(`corpus missing: ${repoDir} not found. Set BB_CORPUS_ROOT.`)
  process.exit(1)
}

const files = (execFileSync("git", ["-C", repoDir, "ls-files"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => f.endsWith(".sol"))
  .slice(0, MAX_FILES))
if (files.length === 0) {
  console.error("no .sol files discovered — refusing to report a vacuous pass")
  process.exit(1)
}

const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts.default ?? wts
const L = wts.Language ?? wts.default?.Language
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter/tree-sitter.wasm") })
const grammar = await L.load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-solidity.wasm")))
const parser = new P()
parser.setLanguage(grammar)

const mod: any = await import(path.join(ROOT, "src/ast/real-solidity-analyzer.ts"))
const analyzer = new mod.RealSolidityAnalyzer()

type Md = Record<string, unknown>
let rowsTotal = 0
let withExternalTarget = 0
let withBoth = 0
let mirroredOnly = 0 // isExternalTarget without externalTarget — a row that gained the key some other way
let lostExternal = 0 // a row that SHOULD have externalTarget and does not
const typesWithMirror = new Set<string>()
const typesWithOldKey = new Set<string>()

for (const rel of files) {
  const abs = path.join(repoDir, rel)
  const content = fs.readFileSync(abs, "utf8")
  const tree = parser.parse(content)
  const result = analyzer.analyze(tree.rootNode, content, abs, { projectRoot: repoDir })
  tree.delete?.()
  for (const r of result.relationships ?? []) {
    rowsTotal++
    const md = (r.metadata ?? {}) as Md
    const old = md.externalTarget === true
    const mirrored = md.isExternalTarget === true
    if (old) {
      withExternalTarget++
      typesWithOldKey.add(String(r.type))
      if (mirrored) {
        withBoth++
        typesWithMirror.add(String(r.type))
      } else {
        lostExternal++
      }
    } else if (mirrored) {
      mirroredOnly++
    }
  }
}

console.log(`\nS2-30 external-flag falsifier — ${files.length} files, ${rowsTotal} relationship rows\n`)
console.log(`rows carrying externalTarget : ${withExternalTarget}`)
console.log(`  ...also carrying the mirror : ${withBoth}`)
console.log(`  ...new key but not the old  : ${mirroredOnly}`)
console.log(`  ...MISSING the mirror       : ${lostExternal}`)
console.log(`  old key on types            : ${[...typesWithOldKey].sort().join(", ") || "(none)"}`)
console.log(`  mirror on types             : ${[...typesWithMirror].sort().join(", ") || "(none)"}\n`)

// Non-vacuity first: an empty population cannot prove anything.
check(
  withExternalTarget > 0,
  "(pre) non-vacuity",
  withExternalTarget > 0
    ? `${withExternalTarget} rows carry externalTarget, so the checks below have a population`
    : "NO row carried externalTarget — the checks would be vacuous, so this run is a failure",
)

// (a) MIRROR — the claim must be published in the spelling the store reads.
check(
  lostExternal === 0 && withBoth === withExternalTarget,
  "(a) mirror",
  lostExternal === 0
    ? `all ${withExternalTarget} externalTarget rows also carry isExternalTarget`
    : `${lostExternal} of ${withExternalTarget} externalTarget rows lack isExternalTarget`,
)

// (b) COVERAGE — R5: more than one write site, so more than one relationship type.
check(
  typesWithMirror.size > 1,
  "(b) coverage across sites",
  typesWithMirror.size > 1
    ? `mirror present on ${typesWithMirror.size} relationship types (${[...typesWithMirror].sort().join(", ")}) — proves more than one write site is covered`
    : `mirror present on only ${typesWithMirror.size} relationship type (${[...typesWithMirror].sort().join(", ") || "none"}) — a single-site fix, which R5 calls not a fix`,
)

// (c) PRESERVED — the old key must survive; this adds a spelling, it does not rename one.
check(
  lostExternal === 0 && typesWithOldKey.size === typesWithMirror.size,
  "(c) externalTarget preserved",
  lostExternal === 0 && typesWithOldKey.size === typesWithMirror.size
    ? `every mirrored row kept externalTarget (old key on ${typesWithOldKey.size} types, mirror on ${typesWithMirror.size})`
    : `old key on ${typesWithOldKey.size} types vs mirror on ${typesWithMirror.size}; ${withExternalTarget - withBoth} rows lost the old key`,
)

console.log("")
if (fail.length > 0) {
  console.log(`FAIL (${fail.length}): ${fail.join("; ")}`)
  process.exit(1)
}
console.log("PASS — externalTarget and isExternalTarget agree on every row, across more than one edge kind.")
process.exit(0)
