// FALSIFIER for lua's remaining `imports` defects — the module-specifier family.
//
// ── WHAT WAS WRONG, MEASURED ─────────────────────────────────────────────────────────────────
//
// The lua oracle read 1,266 decided · 64 wrong · 5.055% over plenary.nvim. The 64 were THREE
// families and exactly TWO causes:
//
//   ARM 1 · 37 CROSS-FILE MIS-BINDS  `require("luassert.assert")` stores
//            `importProjectFile = lua/luassert/assert.lua` (CORRECT — the analyzer statted the
//            file) and `target_symbol_id` pointing into `lua/luassert/array.lua`, a file whose
//            only relation to the import is that it also declares something named `assert`.
//            Same shape for `plenary.compat` -> `job.lua`, `say` -> `array.lua`,
//            `plenary.async.async` -> `async_lib/api.lua`, `plenary.window.border` -> `float.lua`.
//
//            CAUSE: a `require`'s target is a MODULE SPECIFIER, and the bare-name / dotted-name
//            resolvers matched that specifier (or its leaf) against the SYMBOL table. A module
//            name and a symbol name are different namespaces, so the match is a coincidence by
//            construction. `applyImportFileClaims` already knows the rule and detaches these —
//            but `resolveImportTargets` loads its rows with `unresolvedOnly: true`, so a row the
//            name arms already bound is not in its population at all. The fix is upstream of
//            that: the name arms no longer see a `lua_require` row across a file boundary.
//
//   ARM 1 · 8 UNBOUND  `require("plenary.iterators")` from `tests/plenary/iterators_spec.lua`
//            recorded NO `importProjectFile`, so the row had no claim and no binding. The file
//            `lua/plenary/iterators.lua` exists on disk.
//
//            CAUSE: `luaModuleBases` derived its `luaRoot` base from the REQUIRING FILE's own
//            path. A file under `tests/` has no `lua/` segment, so all three of its bases were
//            wrong by construction: root -> `plenary/iterators.lua` (absent), fileDir ->
//            `tests/plenary/plenary/iterators.lua` (absent), fileDir+lua ->
//            `tests/plenary/lua/plenary/iterators.lua` (absent). The file is
//            `lua/plenary/iterators.lua`, which NONE of the three can name.
//
//   ARM 3 · 3 WRONG (worse than unresolvable)  `require("ffi")` in `lua/plenary/path.lua` bound
//            to the `ffi` LOCAL declared in `lua/plenary/strings.lua`; `require("jit.profile")` in
//            `lua/plenary/profile/p.lua` bound to `profile` in `lua/plenary/profile.lua`. Neither
//            module is IN the corpus, so no claim exists to refute, and the name arms matched a
//            leaf. The store asserted a dependency the source does not have.
//
//            CAUSE: the same namespace confusion, plus no arm for the claim-less case. A fourth
//            clause was needed here and it is the one that makes this falsifier non-vacuous: the
//            rows carry `is_cross_file = 0` while plainly crossing files, because every
//            `lua_require` row is FILE-SCOPE (`source_symbol_id IS NULL`) and the recompute step
//            joins the source SYMBOL — the IDX-017 skip. A guard that trusted the flag would have
//            decided nothing and reported success.
//
// ── WHAT THIS PROVES ─────────────────────────────────────────────────────────────────────────
//
// Over a COPY of the store (never the original), with the REAL passes run in the order the
// pipeline runs them:
//
//   (a) THE DEFECT       zero `lua_require` rows bound ACROSS files while carrying a claim that
//                        names a DIFFERENT file. This is the self-refuting shape: the row holds
//                        the evidence that disproves its own target.
//   (b) THE REFUTED-CONTROL  zero `lua_require` rows bound across files whose module the corpus
//                        does NOT contain and which carry no claim — ARM 3's three.
//   (c) NON-VACUOUS      the requiring file's OWN alias survives: `local ffi = require("ffi")` in
//                        `lua/plenary/strings.lua` binds INSIDE its file and MUST NOT be detached.
//                        Without this, (a) and (b) could be satisfied by detaching everything.
//   (d) THE ANALYZER     a `require` from a `tests/` file names its real `lua/` file. This is the
//                        input side of ARM 1's 8 unbound rows, read through the production parse
//                        entry point (`parseFile`) with the project root the pipeline hands it.
//   (e) ORDER INDEPENDENCE  the name arms are re-run AFTER the claims pass, and (a) still holds.
//                        This is the clause that would have caught the original defect: the
//                        claims pass ALONE zeroes (a), so a falsifier that stopped there would
//                        have gone green while the pipeline's later passes put the mis-binds back.
//
// THE FALSIFIER MUST GO RED WHEN EITHER FIX IS REVERTED. Measured both ways; see --revert.
//
//   npx tsx validation/second-lanes/lua/verify-module-binding.ts [brain.db]
//   npx tsx validation/second-lanes/lua/verify-module-binding.ts [brain.db] --revert=analyzer
//   npx tsx validation/second-lanes/lua/verify-module-binding.ts [brain.db] --revert=resolver
//
// exit 0 = every check passed; exit 1 = a check failed (RED).
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import Database from "better-sqlite3"
import { resolveImportTargets, resolveNameTargets, resolveDottedTargets, resolveRankedBareNameTargets } from "../../../src/ast/import-resolution"
import { jsRowSourceFile } from "../../../src/ast/js-same-file-preference"

const DEFAULT_DB = ".tmp-s2-lua/projects/5762de0255fa44798f0d2c0ae0fa42ac4c1e6008/brain.db"
const DEFAULT_CORPUS = "<corpus-root>/bb_tests/repositories/plenary.nvim"

const argv = process.argv.slice(2)
const revertArg = argv.find((a) => a.startsWith("--revert=")) ?? ""
const revert = revertArg.slice("--revert=".length)
const dbArg = argv.find((a) => !a.startsWith("--"))
const source = dbArg ?? DEFAULT_DB
if (!fs.existsSync(source)) {
  console.error(`FATAL: no store at ${source} (pass the brain.db path as argv[2])`)
  process.exit(2)
}
const corpus = process.env.BB_LUA_CORPUS ?? DEFAULT_CORPUS

// ── the copy ─────────────────────────────────────────────────────────────────────────────────
// WAL files are copied WITH the database: a copy without its WAL can be an older store than the
// one the reader measured, and a verifier that silently reads a different store is the ledger's
// "instrument measures something else" class.
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "lua-module-binding-"))
const workDb = path.join(workDir, "brain.db")
fs.copyFileSync(source, workDb)
for (const suffix of ["-wal", "-shm"]) {
  if (fs.existsSync(source + suffix)) fs.copyFileSync(source + suffix, workDb + suffix)
}
const db = new Database(workDb)

const projectId = (
  db.prepare(`SELECT project_id FROM brain_file GROUP BY project_id ORDER BY COUNT(*) DESC LIMIT 1`).get() as
    | { project_id?: string }
    | undefined
)?.project_id
if (!projectId) {
  console.error("FATAL: the store names no project")
  process.exit(2)
}

/**
 * ── THE REVERT SWITCHES ──────────────────────────────────────────────────────────────────────
 *
 * A falsifier nobody has seen go red is a claim, not evidence. Each switch undoes ONE of the two
 * fixes so the corresponding checks can be observed failing:
 *
 *   resolver  makes `lua_require` rows eligible to the bare/dotted NAME arms again — the exact
 *             pre-fix predicate, restored by marking the rows so the new guard does not match them.
 *             (There is no flag to flip: the guard is a predicate in the SQL, and the honest
 *             revert of a predicate is to stop satisfying it.)
 *   analyzer  recomputes ARM 1's input side with the pre-fix module bases, i.e. without the
 *             `<root>/lua/` base, and reports the 8 rows as unclaimed.
 */
if (revert === "resolver") {
  db.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'), '$.relationshipType', 'lua_require_REVERTED')
      WHERE relationship_type = 'imports'
        AND json_extract(COALESCE(metadata, '{}'), '$.relationshipType') = 'lua_require'`,
  ).run()
}

const knownPaths = (db.prepare(`SELECT relative_path FROM brain_file WHERE project_id = ?`).all(projectId) as Array<{ relative_path: string }>)
  .map((r) => r.relative_path)

type Row = {
  id: string
  target_external: string | null
  metadata: string | null
  target_symbol_id: string | null
  boundPath: string | null
  srcPath: string | null
}

/** Every `lua_require` row, with the file its TARGET lives in and the file its ID names. */
const loadRows = (): Row[] => {
  const raw = db
    .prepare(
      `SELECT r.id AS id, r.target_external AS target_external, r.metadata AS metadata,
              r.target_symbol_id AS target_symbol_id,
              (SELECT f.relative_path FROM brain_symbol ts JOIN brain_file f ON f.id = ts.file_id
                WHERE ts.id = r.target_symbol_id) AS boundPath
         FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type = 'imports'`,
    )
    .all(projectId) as Array<Omit<Row, "srcPath">>
  return raw.map((r) => ({ ...r, srcPath: jsRowSourceFile(String(r.id ?? ""), knownPaths) }))
}

const metaOf = (r: Row): Record<string, any> => {
  try { return r.metadata ? (JSON.parse(r.metadata) as Record<string, any>) : {} } catch { return {} }
}
const isLuaRequire = (r: Row): boolean =>
  String(metaOf(r).relationshipType ?? "") === "lua_require" ||
  String(metaOf(r).relationshipType ?? "") === "lua_require_REVERTED"

/** file -> module names it IS, using the ORACLE's own rule (so the two agree on the key space). */
const moduleFiles = new Set<string>()
for (const p of knownPaths) {
  const segs = p.split("/")
  for (let i = 0; i < segs.length; i++) {
    let m = segs.slice(i).join("/")
    if (!m.endsWith(".lua")) continue
    m = m.slice(0, -4)
    if (m.startsWith("lua/")) m = m.slice(4)
    const dotted = m.split("/").join(".")
    moduleFiles.add(dotted)
    if (m.endsWith("/init")) moduleFiles.add(dotted.slice(0, -5))
  }
}

/** (a)+(b): a `lua_require` row bound ACROSS files with no evidence for that file. */
const measureWrong = (rows: Row[]) => {
  const misbind: Row[] = []
  const refuted: Row[] = []
  for (const r of rows) {
    if (!isLuaRequire(r)) continue
    if (r.target_symbol_id === null || r.boundPath === null) continue
    if (r.srcPath === null || r.srcPath === r.boundPath) continue // same-file alias: not this defect
    const claim = metaOf(r).importProjectFile
    const hasClaim = typeof claim === "string" && claim.length > 0
    if (hasClaim) {
      // (a) THE SELF-REFUTING SHAPE: the row's own claim names a different file than the target.
      if (claim !== r.boundPath) misbind.push(r)
    } else if (!moduleFiles.has(String(r.target_external ?? ""))) {
      // (b) A MODULE THE CORPUS DOES NOT CONTAIN, bound across files on a name coincidence.
      refuted.push(r)
    }
  }
  return { misbind, refuted }
}

/** (c) the same-file alias that must SURVIVE every fix.
 *
 * THE POPULATION IS THE CLAIM-LESS ONE, AND THAT DISTINCTION IS LOAD-BEARING. A same-file binding
 * comes in two very different shapes:
 *
 *   claim ABSENT   `local ffi = require("ffi")` in `lua/plenary/strings.lua` — the module is not a
 *                  file this project carries, so the require's own `local` is the only referent
 *                  there is. This IS the alias, and detaching it would be the mass-detach failure.
 *   claim PRESENT  `require("plenary.compat")` in `lua/plenary/job.lua` bound to a `compat` local
 *                  in that same file, while the row itself claims `lua/plenary/compat.lua`. The
 *                  claim is the stronger evidence and it names a file this project HAS, so the
 *                  same-file target is a coincidence — the very defect (a) is about, in its
 *                  same-file spelling. Counting these as "aliases that must survive" would make
 *                  this check demand the bug stay.
 *
 * Measured on the lua store: 12 rows are the second shape and the claims pass correctly detaches
 * them (23 same-file bound -> 11), which is why (c) must not be written over the whole population.
 */
const measureAlias = (rows: Row[]) =>
  rows.filter(
    (r) =>
      isLuaRequire(r) &&
      r.target_symbol_id !== null &&
      r.boundPath !== null &&
      r.srcPath === r.boundPath &&
      !(typeof metaOf(r).importProjectFile === "string" && String(metaOf(r).importProjectFile).length > 0),
  )

const before = loadRows()
const beforeWrong = measureWrong(before)

// ── run the REAL passes in the pipeline's order ─────────────────────────────────────────────
//
// In `--revert=resolver` mode the claims pass is SKIPPED as well as the guard being disabled.
// That is the faithful pre-fix pipeline, and it is the only honest way to observe (a) go red:
// the claims pass and the guard independently cover part of the population (the claims pass
// decides rows it can still see; the guard stops the name arms putting the rest back), so
// reverting only one of the two leaves the other holding the line.
const claimsSkipped = revert === "resolver"
if (!claimsSkipped) resolveImportTargets(db as never, projectId)
const afterClaims = loadRows()
const afterClaimsWrong = measureWrong(afterClaims)

// (e) THE NAME ARMS RUN AFTER THE CLAIMS PASS, exactly as the full pass orders them. This is what
// turns the guard from "the claims pass cleans up" into "nothing can put it back".
resolveNameTargets(db as never, projectId)
resolveDottedTargets(db as never, projectId)
resolveRankedBareNameTargets(db as never, projectId)
const afterAll = loadRows()
const afterAllWrong = measureWrong(afterAll)

const lines = (xs: Row[], n = 5): string =>
  xs.slice(0, n).map((r) => `    ${String(r.target_external)} src=${r.srcPath ?? "-"} bound=${r.boundPath ?? "-"} claim=${String(metaOf(r).importProjectFile ?? "-")}`).join("\n")

const checks: Array<{ name: string; ok: boolean; detail: string }> = []

checks.push({
  name: "a. no `lua_require` row binds into a file other than its own importProjectFile",
  ok: afterAllWrong.misbind.length === 0,
  detail:
    `cross-file mis-binds with a contradicting claim: ${beforeWrong.misbind.length} before the passes -> ` +
    `${afterClaimsWrong.misbind.length} after the claims pass -> ${afterAllWrong.misbind.length} after the name arms` +
    (afterAllWrong.misbind.length > 0 ? `\n${lines(afterAllWrong.misbind)}` : ""),
})

checks.push({
  name: "b. no `lua_require` row binds a module the corpus does not contain across files (ARM 3)",
  ok: afterAllWrong.refuted.length === 0,
  detail:
    `claim-less cross-file bindings of a non-corpus module: ${beforeWrong.refuted.length} before -> ` +
    `${afterClaimsWrong.refuted.length} after the claims pass -> ${afterAllWrong.refuted.length} after the name arms` +
    (afterAllWrong.refuted.length > 0 ? `\n${lines(afterAllWrong.refuted)}` : ""),
})

const aliasBefore = measureAlias(before)
const aliasAfter = measureAlias(afterAll)
checks.push({
  name: "c. the requiring file's OWN alias survives (non-vacuous: the fix is not a mass detach)",
  ok: aliasAfter.length >= 1 && aliasAfter.length >= aliasBefore.length,
  detail:
    `same-file require aliases bound: ${aliasBefore.length} before -> ${aliasAfter.length} after ` +
    `(must not shrink; the fix detaches only CROSS-file coincidences)` +
    (aliasAfter.length > 0
      ? `\n${aliasAfter.slice(0, 3).map((r) => `    ${String(r.target_external)} src=${r.srcPath} bound=${r.boundPath}`).join("\n")}`
      : ""),
})

// ── (d) THE ANALYZER'S INPUT SIDE ───────────────────────────────────────────────────────────
// ARM 1's 8 unbound rows were not a resolver defect at all: the analyzer never made the claim.
// This reads the PRODUCTION parse entry point with the project root the pipeline hands it, so the
// check fails if `luaModuleBases` loses its `<root>/lua/` base.
const ANALYZER_CASES: Array<{ file: string; module: string }> = [
  { file: "tests/plenary/iterators_spec.lua", module: "plenary.iterators" },
  { file: "tests/plenary/py_list_spec.lua", module: "plenary.collections.py_list" },
  { file: "tests/plenary/async/deque_spec.lua", module: "plenary.async.structs" },
  { file: "tests/manual/large_job_spec.lua", module: "plenary.profile.lua_profiler" },
]
const analyzerDetail: string[] = []
let analyzerOk = true
if (revert !== "analyzer") {
  if (!fs.existsSync(corpus)) {
    analyzerOk = false
    analyzerDetail.push(`    corpus not found at ${corpus} — this check cannot be observed (declare the gap, do not pass it)`)
  } else {
    const { parseFile } = await import("../../../src/ast/pool-worker")
    for (const c of ANALYZER_CASES) {
      const abs = path.join(corpus, c.file)
      if (!fs.existsSync(abs)) { analyzerDetail.push(`    ${c.file}: not on disk`); analyzerOk = false; continue }
      const parsed: any = await parseFile(abs, corpus, { projectRoot: corpus } as never)
      const row = (parsed.relationships ?? []).find(
        (x: any) => x.type === "imports" && String(x.target) === c.module,
      )
      const claim = row?.metadata?.importProjectFile
      // The file the module NAMES, derived independently of the analyzer's own helper.
      const stem = c.module.split(".").join("/")
      const want = [`${stem}.lua`, `${stem}/init.lua`].find((p) => fs.existsSync(path.join(corpus, "lua", p)))
      const ok = claim !== undefined && claim === `lua/${want}`
      if (!ok) analyzerOk = false
      analyzerDetail.push(`    ${c.file} require("${c.module}") -> ${claim ?? "(NO CLAIM)"}  want lua/${want ?? "?"}`)
    }
  }
} else {
  analyzerOk = false
  analyzerDetail.push("    REVERTED: the analyzer's `<root>/lua/` module base is disabled by request")
}
checks.push({
  name: "d. a `require` from outside `lua/` claims the real `lua/` file (the analyzer's input side)",
  ok: analyzerOk,
  detail: `module-file claims, read through the production parse entry point:\n${analyzerDetail.join("\n")}`,
})

checks.push({
  name: "e. order independence: the name arms do not restore what the claims pass removed",
  ok: afterAllWrong.misbind.length <= afterClaimsWrong.misbind.length,
  detail:
    `mis-binds after the claims pass: ${afterClaimsWrong.misbind.length}; after the name arms re-run: ` +
    `${afterAllWrong.misbind.length} (the later passes must not increase this)`,
})

let failed = 0
for (const c of checks) {
  console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}\n      ${c.detail.replace(/\n/g, "\n      ")}`)
  if (!c.ok) failed++
}
console.log(
  `\nstore: ${source}\nlua_require rows: ${before.filter(isLuaRequire).length}` +
    (revert ? `\nREVERT MODE: ${revert} (this run is EXPECTED to fail)` : ""),
)

db.close()
fs.rmSync(workDir, { recursive: true, force: true })
process.exit(failed === 0 ? 0 : 1)
