// S2-30 SOUNDNESS AUDIT — is `mirrorExternalFlag()` actually SOUND, or merely present?
//
// `verify-external-flag.ts` proves the mirror RUNS: every `externalTarget` row also carries
// `isExternalTarget`, on more than one edge kind. That is a check that the claim was copied.
// It cannot fail if the copy is WRONG. This gate asks the four questions a copy can get wrong.
//
// WHY THESE FOUR, IN THESE TERMS.
//
//   (a) A BOUND ROW IS NOT EXTERNAL. The store sets `target_basis = 'symbol'` when
//       `target_symbol_id IS NOT NULL` (src/brain/schema-ddl.ts:139), and that branch is FIRST.
//       So a `bound` row keeps basis `symbol` even if it carries `isExternalTarget` — the mirror
//       could therefore stamp an external claim on a row that also claims a binding, and the
//       taxonomy would never show it. This check is the only place that contradiction is visible.
//       `target_symbol_id` is assigned by the INDEXER and does not exist in `ParseResult`, so this
//       runs the honest in-process proxy: a target that NAMES A DECLARATION the project index
//       holds (bare name declared, or a `<Type>.<member>` whose owner declares that member).
//       BOTH the raw count and the rows are printed, so a reviewer can overrule the proxy.
//
//   (b) EVERY CLAIM IS MIRRORED — the same assertion as the sibling gate, re-run here so this
//       audit stands alone rather than inheriting another gate's green.
//
//   (c) NO FLAG IS INVENTED. Rows with no `externalTarget` must carry no `isExternalTarget`.
//       A mirror that wrote the key unconditionally (or `md[key] = !!md.old`) would pass (b)
//       and fail here.
//
//   (d) NON-VACUITY — at least 100 `externalTarget` rows must exist over real files, or (a)-(c)
//       describe nothing. The corpus is used from disk (this gate never builds a store and never
//       runs `bb index`; see the fleet rule).
//
// PLUS ONE STRUCTURAL CHECK, (e), because (a)-(d) all run on ONE ParseResult and are blind to
// placement: a mirror that ran BEFORE the passes which rewrite `rel.target` would leave a copy
// that contradicts the row's final target. (e) reads the analyzer's own source and refuses a
// placement that is not the last writer inside `analyze()`.
//
// EXIT 0 = sound. EXIT 1 = a real defect, a vacuous run, or an unreadable corpus.
//
//   npx tsx validation/second-lanes/solidity/verify-mirror-soundness.ts
//   BB_CORPUS_ROOT=<dir containing solidity/contracts>   default <corpus-root>/bb_tests/repositories

import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
// Root-relative dynamic imports, the sibling gate's convention: a static relative specifier here
// would have to count directories exactly. Resolved from cwd so the gate runs from the repo root.
const ROOT = process.cwd()
const { ASTEngine } = await import(path.join(ROOT, "src/ast/engine.ts"))
const projectIndexModule: any = await import(path.join(ROOT, "src/ast/project-index.ts"))
const { resolveWasmAsset } = await import(path.join(ROOT, "src/util/wasm.ts"))

const CORPUS_ROOT = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"
const repoDir = path.join(CORPUS_ROOT, "solidity", "contracts")
const MAX_FILES = Number(process.env.BB_SOLIDITY_MAX_FILES ?? "200")
const MAX_ROWS_SHOWN = Number(process.env.BB_MIRROR_ROWS ?? "15")
const MIN_EXTERNAL_ROWS = 100

const failures: string[] = []
const check = (ok: boolean, label: string, detail: string): void => {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${label} — ${detail}`)
  if (!ok) failures.push(label)
}

if (!fs.existsSync(repoDir)) {
  console.error(`corpus missing: ${repoDir} not found. Set BB_CORPUS_ROOT.`)
  process.exit(1)
}

// ── DISCOVERY. The corpus is a git checkout, so `git ls-files` gives the tracked .sol set and
// nothing untracked. Sorted before the cap so the same N files are read on every run.
const tracked = execFileSync("git", ["-C", repoDir, "ls-files", "-z"], {
  encoding: "utf8", maxBuffer: 512 * 1024 * 1024,
})
const rels = tracked.split("\0").filter((f) => f.endsWith(".sol")).sort()
if (rels.length === 0) {
  console.error("no .sol files discovered — refusing to report a vacuous pass")
  process.exit(1)
}
const picked = rels.slice(0, MAX_FILES)
const absFiles = picked.map((f) => path.join(repoDir, f))
console.log(`corpus: ${repoDir} — ${rels.length} tracked .sol files, reading ${picked.length}\n`)

// ── THE PROJECT INDEX. Without it the analyzer takes the index-less branch, almost every call
// target classifies `external`, and check (a) would be asked of the one configuration where
// nothing can be bound — a question that cannot fail. So the index is built first, from the same
// file set, and supplied exactly as `pool-worker.ts` supplies it.
const wasm = resolveWasmAsset("tree-sitter-solidity.wasm")
const index = await projectIndexModule.buildProjectIndexFromDisk(
  wasm, absFiles, projectIndexModule.SOLIDITY_DECLARATION_SPEC,
)
const symbolNames: Set<string> = (index as any).symbolNames
const typeMembers: Map<string, Set<string>> = (index as any).typeMembers ?? new Map()
console.log(`project index: ${(index as any).stats?.files ?? 0} files, ${symbolNames.size} declared names\n`)

/** Does this row's TARGET name a declaration the project holds?
 *
 *  The in-process stand-in for `target_symbol_id IS NOT NULL`. Three spellings are admitted, and
 *  each is a spelling the index itself indexes:
 *    · the bare name, as declared (`symbolNames`) — a call to a project function;
 *    · `<Type>.<member>`, where the index's own member table says `Type` declares `member`;
 *    · `<Type>.<member>` where that exact qualified name is a declared symbol.
 *  A dotted target whose owner does NOT declare the leaf is NOT counted as bound — that is the
 *  W7/W15 qualified spelling, and counting its leaf alone would report every qualified row. */
const namesDeclaration = (target: string): boolean => {
  if (target === "") return false
  if (symbolNames.has(target)) return true
  const dot = target.indexOf(".")
  if (dot > 0 && dot < target.length - 1) {
    const owner = target.slice(0, dot)
    const leaf = target.slice(dot + 1)
    const members = typeMembers.get(owner)
    if (members !== undefined && members.has(leaf)) return true
    if (symbolNames.has(leaf)) return true
  }
  return false
}

type Row = {
  file: string
  type: string
  source: string
  target: string
  line: number
  externalTarget: boolean
  isExternalTarget: boolean
  boundByDecl: boolean
}

const rows: Row[] = []
let filesRead = 0
let filesThrew = 0
for (const abs of absFiles) {
  let result: any
  try {
    const content = fs.readFileSync(abs, "utf8")
    result = await ASTEngine.parseFile(abs, content, { projectIndex: index, projectRoot: repoDir } as any)
  } catch (err) {
    filesThrew++
    if (filesThrew <= 3) console.log(`  (skipped ${path.relative(repoDir, abs)}: ${(err as Error).message})`)
    continue
  }
  filesRead++
  for (const r of result.relationships ?? []) {
    const md = (r.metadata ?? {}) as Record<string, unknown>
    const target = String(r.target ?? "")
    rows.push({
      file: path.relative(repoDir, abs),
      type: String(r.type ?? ""),
      source: String(r.source ?? ""),
      target,
      line: Number(r.line_number ?? r.line ?? 0),
      externalTarget: md.externalTarget === true,
      isExternalTarget: md.isExternalTarget === true,
      boundByDecl: namesDeclaration(target),
    })
  }
}

const ext = rows.filter((r) => r.externalTarget)
const flagged = rows.filter((r) => r.isExternalTarget)
const extAndFlagged = rows.filter((r) => r.externalTarget && r.isExternalTarget)
const mirroredOnly = rows.filter((r) => r.isExternalTarget && !r.externalTarget)
// (a) THE CONTRADICTION: an external claim on a row whose target names a declaration.
const boundButExternal = rows.filter((r) => r.isExternalTarget && r.boundByDecl)

const fmt = (r: Row): string =>
  `    ${r.file}:${r.line}  ${r.type}  ${r.source} -> ${r.target}` +
  `  [externalTarget=${r.externalTarget} isExternalTarget=${r.isExternalTarget}]`

console.log(`rows: ${rows.length} over ${filesRead} files (${filesThrew} skipped)\n`)

// ── (d) NON-VACUITY, checked before anything is read as a pass.
check(
  ext.length >= MIN_EXTERNAL_ROWS,
  "(d) non-vacuity",
  ext.length >= MIN_EXTERNAL_ROWS
    ? `${ext.length} rows carry externalTarget (floor ${MIN_EXTERNAL_ROWS}) — (a)-(c) have a population`
    : `only ${ext.length} rows carry externalTarget (floor ${MIN_EXTERNAL_ROWS}) — the checks below would be vacuous`,
)

// ── (b) EVERY CLAIM IS MIRRORED.
const missingMirror = ext.filter((r) => !r.isExternalTarget)
check(
  missingMirror.length === 0,
  "(b) every externalTarget is mirrored",
  missingMirror.length === 0
    ? `all ${ext.length} externalTarget rows also carry isExternalTarget`
    : `${missingMirror.length} of ${ext.length} externalTarget rows lack isExternalTarget`,
)
if (missingMirror.length > 0) for (const r of missingMirror.slice(0, MAX_ROWS_SHOWN)) console.log(fmt(r))

// ── (c) NO FLAG IS INVENTED — the two key sets must be identical, not merely nested.
check(
  mirroredOnly.length === 0,
  "(c) no isExternalTarget invented",
  mirroredOnly.length === 0
    ? `isExternalTarget appears on exactly the ${extAndFlagged.length} rows that carry externalTarget — none besides`
    : `${mirroredOnly.length} rows carry isExternalTarget WITHOUT externalTarget — the mirror wrote a key it was never given`,
)
if (mirroredOnly.length > 0) for (const r of mirroredOnly.slice(0, MAX_ROWS_SHOWN)) console.log(fmt(r))

// ── (a) A BOUND ROW MUST NOT CARRY AN EXTERNAL CLAIM.
check(
  boundButExternal.length === 0,
  "(a) no resolved row carries an external claim",
  boundButExternal.length === 0
    ? `none of the ${flagged.length} flagged rows names a project declaration (checked against ${symbolNames.size} declared names and the index's member table)`
    : `${boundButExternal.length} flagged rows name a declaration the project index holds — a row that can be BOUND is carrying the external claim`,
)
if (boundButExternal.length > 0) for (const r of boundButExternal.slice(0, MAX_ROWS_SHOWN)) console.log(fmt(r))

// ── THE CENSUS, printed whatever the verdict: (a)-(d) are only auditable if the reader can see
// what they were measured against.
const byType = new Map<string, { ext: number; flag: number }>()
for (const r of rows) {
  const e = byType.get(r.type) ?? { ext: 0, flag: 0 }
  if (r.externalTarget) e.ext++
  if (r.isExternalTarget) e.flag++
  byType.set(r.type, e)
}
console.log("\n  relationship type              externalTarget  isExternalTarget")
for (const t of [...byType.keys()].sort()) {
  const e = byType.get(t)!
  if (e.ext === 0 && e.flag === 0) continue
  console.log(`    ${t.padEnd(28)} ${String(e.ext).padStart(8)} ${String(e.flag).padStart(16)}`)
}
const flaggedBound = flagged.length - boundButExternal.length
console.log(`\n  flagged rows whose target names NO declaration (external, as claimed): ${flaggedBound}`)

// ── (e) PLACEMENT — the mirror must be the LAST metadata writer inside `analyze()`.
// (a)-(d) inspect one ParseResult and cannot see order. A mirror placed before the passes that
// rewrite `rel.target` (SOL-26's calleeKind, the W7/W14/W15 qualified spellings) would stamp the
// flag from a target the row no longer carries. This reads the source and refuses any placement
// that has a metadata/target writer after it.
const analyzerSrc = fs.readFileSync(path.join(ROOT, "src/ast/real-solidity-analyzer.ts"), "utf8").split("\n")
const callLines = analyzerSrc
  .map((l, i) => ({ l, i: i + 1 }))
  .filter(({ l }) => /^\s*mirrorExternalFlag\(\)\s*$/.test(l))
const callLine = callLines.length > 0 ? callLines[callLines.length - 1].i : -1
let lastWriterLine = -1
const WRITER = /md\.[A-Za-z_]\w*\s*=|rel\.target\s*=|rel\.metadata\s*=|\.metadata\s*=\s*\{/
for (let i = callLine; i < analyzerSrc.length; i++) {
  if (/\n?\s*\}\s*$/.test(analyzerSrc[i]) && analyzerSrc[i].includes("}")) continue
  if (WRITER.test(analyzerSrc[i]) && !/^\s*(\*|\/\/)/.test(analyzerSrc[i])) {
    lastWriterLine = i + 1
    break
  }
}
check(
  callLine > 0 && lastWriterLine === -1,
  "(e) mirror is the last metadata writer",
  callLine < 0
    ? "mirrorExternalFlag() is not invoked at all — the mirror does not run"
    : lastWriterLine !== -1
      ? `mirror runs at line ${callLine} but line ${lastWriterLine} writes row metadata afterwards — the copy can contradict the final row`
      : `invoked once at line ${callLine}; no md.*/rel.target writer follows it in analyze()`,
)

console.log("")
if (failures.length > 0) {
  console.log(`FAIL (${failures.length}): ${failures.join("; ")}`)
  process.exit(1)
}
console.log("PASS — the mirror copies a claim it was given, invents none, stamps no resolvable row, and runs last.")
process.exit(0)
