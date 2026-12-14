// FALSIFIER for SOL-REMAP — the analyzer must honour the project's own `remappings.txt` BEFORE it
// decides an import names no file.
//
// THE DEFECT (measured on <corpus-root>/bb_tests/repositories/solidity, 367 `.sol` files):
// `import {Strings} from "@openzeppelin/contracts/utils/Strings.sol"` names
// `<root>/contracts/utils/Strings.sol` — a file that exists, and that the same target is imported
// RELATIVELY elsewhere (`./Strings.sol`) where it binds 798/798. The analyzer tested the specifier
// literally, found nothing, and `solidity-external-declaration.ts` promoted all 73 such rows to
// EXTERNAL as `solidity-import-path-outside-corpus`.
//
// THE FOUR CHECKS:
//   (a) a remapped specifier whose target EXISTS is not claimed external
//   (b) the rewritten path is the real file path
//   (c) a remapping whose target does NOT exist (forge-std: lib/forge-std/src holds 0 `.sol`) is
//       STILL absent — the fix must not launder a genuinely external import
//   (d) non-vacuity: at least 20 remapped rows exist
//
// The corpus is REAL, not a fixture: it is the one the defect was measured on. The analyzer is
// driven through `ASTEngine.parseFile` — the same entry the indexer uses — with the same
// `{ projectRoot }` context `parallel-indexer.ts` passes, so this measures the production path.
//
// usage: npx tsx validation/second-lanes/solidity/verify-remappings.ts [corpusRoot]
// exit 0 = all pass · exit 1 = a check failed
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const CORPUS = path.resolve(process.argv[2] ?? "<corpus-root>/bb_tests/repositories/solidity")
const REMAP_PREFIX = "@openzeppelin/contracts/"
const ABSENT_PREFIX = "forge-std/"

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`)
  if (!ok) failed++
}

if (!fs.existsSync(path.join(CORPUS, "remappings.txt"))) {
  console.error(`corpus has no remappings.txt: ${CORPUS}`)
  process.exit(1)
}

/** Every `.sol` file in the corpus, corpus-relative POSIX. */
const solFiles: string[] = []
const walk = (dir: string) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(abs)
    else if (entry.name.endsWith(".sol")) solFiles.push(path.relative(CORPUS, abs).split(path.sep).join("/"))
  }
}
walk(CORPUS)

/** Specifier -> the files that import it, so the analyzer is driven over the real importers. */
const importers = new Map<string, string[]>()
const IMPORT_RE = /^\s*import\b[^;]*?["']([^"']+)["']/gm
for (const rel of solFiles) {
  const text = fs.readFileSync(path.join(CORPUS, rel), "utf8")
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[1]!
    if (!spec.startsWith(REMAP_PREFIX) && !spec.startsWith(ABSENT_PREFIX)) continue
    const list = importers.get(spec) ?? []
    if (!list.includes(rel)) list.push(rel)
    importers.set(spec, list)
  }
}

type Row = { src: string; spec: string; md: Record<string, unknown> }

/** Parse every importer and collect its `imports` relationship metadata. */
const rows: Row[] = []
for (const [spec, sources] of importers) {
  for (const src of sources) {
    const abs = path.join(CORPUS, src)
    const out = await ASTEngine.parseFile(abs, fs.readFileSync(abs, "utf8"), { projectRoot: CORPUS })
    for (const r of out.relationships as unknown as Array<{ type: string; metadata?: Record<string, unknown> }>) {
      if (r.type !== "imports") continue
      const md = (r.metadata ?? {}) as Record<string, unknown>
      if (md.importPath !== spec) continue
      rows.push({ src, spec, md })
    }
  }
}

const remappedRows = rows.filter((r) => typeof r.md.importSpecifierRemappedTo === "string")
const isExternal = (r: Row) => r.md.sourcePathClaim !== undefined && r.md.importProjectFile === undefined

// ── (d) NON-VACUITY ────────────────────────────────────────────────────────────────────────────
// A fix that is never exercised passes every check below trivially, so the population is a check.
check(
  "(d) non-vacuity: at least 20 remapped rows exist",
  remappedRows.length >= 20,
  `${remappedRows.length} remapped rows across ${new Set(remappedRows.map((r) => r.spec)).size} specifiers`,
)

// ── (a) A REMAPPED SPECIFIER WHOSE TARGET EXISTS IS NOT CLAIMED EXTERNAL ──────────────────────
// The population is keyed on the SPECIFIER (a fact of the corpus), never on the analyzer's own
// `importSpecifierRemappedTo` marker — otherwise reverting the fix empties the population and the
// check passes on nothing. It must fail on the defect, not merely be skipped by it.
const ozRows = rows.filter((r) => r.spec.startsWith(REMAP_PREFIX))
const ozExisting = ozRows.filter((r) => {
  const expected = `contracts/${r.spec.slice(REMAP_PREFIX.length)}`
  return fs.existsSync(path.join(CORPUS, expected))
})
const ozExternal = ozExisting.filter(isExternal)
check(
  "(a) no @openzeppelin import whose remapped target exists is claimed external",
  ozExisting.length > 0 && ozExternal.length === 0,
  `${ozExisting.length} rows with an existing target, ${ozExternal.length} still external${ozExternal[0] ? ` (e.g. ${ozExternal[0].src} -> ${ozExternal[0].spec})` : ""}`,
)

// ── (b) THE REWRITTEN PATH IS THE REAL FILE PATH ─────────────────────────────────────────────
// The claim must equal `contracts/<rest of specifier>` and that file must be ON DISK — the
// rewrite is checked against the filesystem, not against the analyzer's own opinion. Same reason
// as (a): the population is the specifier set, so a missing rewrite is a FAILURE here (claim is
// undefined and therefore != expected), not an empty pass.
const badClaims: string[] = []
for (const r of ozExisting) {
  const expected = `contracts/${r.spec.slice(REMAP_PREFIX.length)}`
  if (!r.md.importProjectFile || r.md.importProjectFile !== expected) {
    badClaims.push(`${r.src} -> ${r.spec}: claim=${String(r.md.importProjectFile)} expected=${expected}`)
  }
}
check(
  "(b) every such import claims the real rewritten file path",
  ozExisting.length > 0 && badClaims.length === 0,
  `${ozExisting.length} checked, ${badClaims.length} wrong${badClaims[0] ? ` (e.g. ${badClaims[0]})` : ""}`,
)

// ── (c) A REMAPPING WHOSE TARGET DOES NOT EXIST IS STILL ABSENT ──────────────────────────────
// `forge-std=lib/forge-std/src` is a live rule whose target holds 0 `.sol` files (empty submodule).
// The remapping applies and the rewritten path still fails the existence test, so the row MUST keep
// its source-path claim. This is the anti-laundering arm: a fix that marks everything internal
// would pass (a) and fail here.
const forgeRows = rows.filter((r) => r.spec.startsWith(ABSENT_PREFIX))
const forgeOnDisk = forgeRows.map((r) => {
  const rewritten = typeof r.md.importSpecifierRemappedTo === "string" ? (r.md.importSpecifierRemappedTo as string) : null
  return rewritten !== null && fs.existsSync(path.join(CORPUS, rewritten))
})
const forgeWrong = forgeRows.filter((r, i) => forgeOnDisk[i] || !isExternal(r))
check(
  "(c) forge-std (remapping target absent from disk) is still treated as absent",
  forgeRows.length > 0 && forgeWrong.length === 0,
  `${forgeRows.length} rows, ${forgeWrong.length} wrong${forgeWrong[0] ? ` (e.g. ${forgeWrong[0].src} -> ${forgeWrong[0].spec} md=${JSON.stringify(forgeWrong[0].md)})` : ""}`,
)

console.log(
  `\nmeasurement: ${rows.length} remapped-prefix import rows over ${importers.size} distinct specifiers; ` +
    `${remappedRows.length} rewritten; ${remappedRows.filter(isExternal).length} still external`,
)
console.log(failed === 0 ? "PASS (4/4)" : `FAIL (${failed}/4)`)
process.exit(failed === 0 ? 0 : 1)
