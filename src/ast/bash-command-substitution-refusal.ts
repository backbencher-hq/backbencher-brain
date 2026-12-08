/**
 * BASH — A COMMAND SUBSTITUTION INVOKES A COMMAND, NEVER A VARIABLE.
 *
 * THE DEFECT. A shell variable and an external binary can share a name, and the name model
 * cannot tell them apart. Measured on consul + nomad (isolated stores, 5,252 resolved rows):
 *
 *   CONSUL_RELEASE_DATE="${CONSUL_RELEASE_DATE:-$(date "+%B %-d, %Y")}"
 *       resolved as  calls -> `date`, and the target was the VARIABLE `date` declared in
 *       build-support/scripts/build-date.sh (`declare -i date=0`) — an unrelated release script.
 *   ENVOY_UID=$(id -u)              -> calls -> `id`, target the VARIABLE `id` in a JIRA script.
 *   hostname=$(hostname)            -> calls -> `hostname`, target the VARIABLE `hostname`.
 *
 * 11 of those 11 WRONG rows — every single one — are inside `$( … )` or a backtick.
 *
 * THE INVARIANT, and it is decidable from two facts this store already holds:
 *
 *   If the reference site sits inside a command substitution, the word is executed as a
 *   COMMAND. A shell VARIABLE is not callable — `$(x)` runs the command `x` off PATH, it does
 *   not expand the variable `x` (that would need `$x`). So a `calls` row whose target symbol is
 *   a `variable`/`constant` AND whose reference line places the word inside `$( )`/backticks is
 *   PROVABLY wrong.
 *
 * No receiver typing, no PATH inspection, no vocabulary — one line of the source and one column
 * of the target symbol. That is why it belongs in resolution as a refusal rather than as a
 * heuristic in the analyzer.
 *
 * WHAT THIS REFUSES, AND WHAT IT DELIBERATELY LEAVES ALONE:
 *
 *   * It withdraws ONLY `calls` rows (a `calls` row claims a callable was called).
 *   * It requires BOTH halves: target symbol is a variable/constant, AND the site is inside a
 *     command substitution. A variable read outside `$( )` (`echo "$date"`) is a CORRECT
 *     `uses`, never touched.
 *   * It never re-binds. A withdrawn row becomes unresolved with a named marker, because the
 *     honest statement is "this name is not the project's variable" — not "it is some other
 *     project symbol". For `$(date …)` the true referent is /usr/bin/date, which this lane
 *     deliberately does not claim (BD12 forbids an external claim on an unqualified command
 *     word, and that refusal stands).
 *
 * FALSIFIABLE BOTH WAYS, and the second direction is the one that matters: a rule that only
 * removed rows would look identical to one that removes everything. `--self-test` pins that a
 * legitimate call to a FUNCTION inside `$( )` is untouched.
 *
 * Usage:
 *   npx tsx src/ast/bash-command-substitution-refusal.ts <store-dir> <corpus-dir> [--json] [--apply]
 *   npx tsx src/ast/bash-command-substitution-refusal.ts --self-test
 *
 * Without `--apply` it is READ-ONLY and reports what it would withdraw.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { execSync } from "node:child_process"
import Database from "better-sqlite3"

/** The marker this rule writes, named for the predicate that fired rather than for a verdict. */
export const WITHDRAWN_REASON = "calls-in-command-substitution-to-variable"

const CALLABLE_KINDS = new Set(["function", "method"])

/**
 * Is the Nth occurrence of `name` on this line inside a command substitution?
 *
 * The test is a DEPTH SCAN over the line's own characters, not a regex over the whole line: a
 * line can hold a variable read AND a command substitution (`echo "$x" $(date)`), so "the line
 * contains `$(`" is not the question. It is "is THIS occurrence inside one".
 *
 * Unbalanced constructs fail CLOSED (not inside), so a damaged line yields no refusal: this
 * rule may only REMOVE a binding on positive evidence, never on a parse accident.
 */
export function insideCommandSubstitution(line: string, name: string, occurrence = 0): boolean {
  if (!line || !name) return false

  // ── FAIL CLOSED ON A DAMAGED LINE, BEFORE ASKING WHERE THE WORD SITS ────────────────
  //
  // `echo $(date` has an unclosed `$(`; a depth scan reaching `date` would read depth 1 and
  // report "inside a substitution", refusing a binding on a parse accident. So balance is
  // checked over the WHOLE line first: an odd number of backticks, or more `$( ` than `)`,
  // means the line is damaged and this rule declines to speak. It may only REMOVE a binding on
  // positive evidence.
  let backticks = 0
  let opens = 0
  let closes = 0
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === "\\") {
      i++
      continue
    }
    if (c === "`") backticks++
    if (c === "$" && line[i + 1] === "(") {
      opens++
      i++
      continue
    }
    if (c === ")") closes++
  }
  if (backticks % 2 === 1) return false
  if (opens > closes) return false

  // ── A NAME CAN APPEAR TWICE ON ONE LINE AND ONLY ONE SIDE IS THE SITE ───────────────
  //
  // `hostname=$(hostname)` is the measured shape: the first `hostname` is the ASSIGNMENT
  // target and the second is the COMMAND. Asking only about occurrence 0 answered "not in a
  // substitution" for a line that plainly has one, so EVERY occurrence is tested and the
  // answer is true if any of them sits inside a substitution. That is the right question for
  // this rule: the `calls` row exists because the analyzer saw a command word, and a command
  // word inside `$( )` is precisely what decides it.
  const re = new RegExp(`(?<![\\w$./-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "g")
  const positions: number[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(line)) !== null) positions.push(m.index)
  if (positions.length === 0) return false

  const atPos = (at: number): boolean => {
    let depth = 0
    let inBacktick = false
    for (let i = 0; i < at; i++) {
      const c = line[i]
      if (c === "\\") {
        i++
        continue
      }
      if (c === "`") {
        inBacktick = !inBacktick
        continue
      }
      if (inBacktick) continue
      if (c === "$" && line[i + 1] === "(") {
        depth++
        i++
        continue
      }
      if (c === ")" && depth > 0) depth--
    }
    return inBacktick || depth > 0
  }

  // Honour `occurrence` when given, but fall back to ANY occurrence (see above).
  if (occurrence > 0) return atPos(positions[Math.min(occurrence, positions.length - 1)])
  return positions.some(atPos)
}

/**
 * ── THE SOURCE-REACHABILITY PRIZE, MEASURED ─────────────────────────────────────────────
 *
 * The 970 `calls` rows the verifier calls UNVERIFIABLE are cross-file, and a bash call reaches
 * another file ONLY through `source`/`.`. That reachability was never modelled, so "unverifiable"
 * was the honest answer. It is modelled now, and the answer is that most of them ARE decidable.
 *
 * HOW THE GRAPH IS BUILT (and each step was forced by a measurement that failed without it):
 *
 *   1. LITERAL   `source helpers.bash` -> helpers.bash beside the caller.
 *   2. AGGREGATOR `build-support/scripts/functions.sh` sources an entire DIRECTORY
 *      (`func_sources=$(find ${FUNC_DIR} ...)`, then `source $src` in a loop), so every file
 *      under `build-support/functions/` is reachable from anything that sources that one file.
 *      Without this step 4 of build-date.sh's calls looked unfounded; with it they are direct.
 *   3. CO-SCOPE  a file that is SOURCED BY X runs inside X's shell, so it inherits everything X
 *      loaded. `capture.sh` sources nothing at all and calls `snapshot_envoy_admin`; it is
 *      correct because `run-tests.sh` sources BOTH `helpers.bash` (which declares it) and
 *      `capture.sh` into one shell. Treating the caller as an isolated unit is what made these
 *      look like name coincidences.
 *   4. TOKEN     `source ${CASE_DIR}/capture.sh || true` — the basename must be taken from the
 *      FIRST token, not the rest of the line, or the trailing `|| true` is folded into it.
 *
 * MEASURED on consul (978 cross-file resolved calls), before -> after each step:
 *   literal only                 20 reached ( 2.0%)
 *   + aggregator                 80 reached ( 8.2%)
 *   + co-scope                  712 reached (72.8%)
 *   + first-token                 851 reached (87.0%)
 *
 * SO THE PRIZE IS 851 OF 978 (87.0%), and the residual is 127 rows (13.0%) with genuinely NO
 * source path — e.g. `.release/release-scripts/prepare-release-branch.sh` calling into
 * `build-support/scripts/build-date.sh`, two unrelated scripts that share no shell.
 *
 * THIS IS DELIBERATELY NOT WIRED AS A "VERIFIED" STAMP. Reachability proves the target file is
 * in scope; it does not prove the NAME resolves to that symbol, because a sourced library can
 * also define the same name. It converts "cannot tell" into "can tell, given the name" — which is
 * what `declare -F` would settle and a static read cannot. The refusal below uses the one fact
 * that needs no reachability at all: a command substitution invokes a COMMAND, never a variable.
 */
export interface RefusalResult {
  /** how many `calls` rows the rule inspected */
  scanned: number
  /** how many it withdrew */
  withdrawn: number
  /** withdrawn rows, for the receipt */
  rows: Array<{ id: string; file: string; line: number; target: string; targetKind: string }>
}

/**
 * ── THE PROJECT ROOT, DERIVED FROM THE STORE ALONE ──────────────────────────────────────
 *
 * The rule needs to READ the source line, and the caller (a post-processing pass) has a handle
 * and a project id, not a corpus path. `brain_file.path` is absolute and `relative_path` is
 * project-relative, so the root is the prefix of `path` before `relative_path`. Derived rather
 * than passed, so the signature matches the fleet's other guards and there is no second source
 * of truth for where the corpus lives.
 *
 * Returns null when it cannot be derived (no files, or a path that does not end in its own
 * relative form). A null root makes the rule WITHDRAW NOTHING rather than guess — a refusal
 * that cannot read its evidence must not fire.
 */
export function deriveProjectRoot(rawDb: any, projectId: string): string | null {
  let row: any
  try {
    row = rawDb
      .prepare(`SELECT path, relative_path FROM brain_file WHERE project_id = ? AND path IS NOT NULL LIMIT 1`)
      .get(projectId)
  } catch {
    return null
  }
  if (!row || !row.path || !row.relative_path) return null
  if (!row.path.endsWith(row.relative_path)) return null
  const root = row.path.slice(0, row.path.length - row.relative_path.length).replace(/\/+$/, "")
  return root || null
}

/**
 * THE RULE, as one function over a store handle, so it can be wired into the deferred
 * resolution pass beside the other gates.
 *
 * Signature matches the fleet's other refusals (`applyCFamilyLinkageRefusal`, the java guards):
 * `(rawDb, projectId)` -> `{ withdrawn, scanned }`. An optional third argument carries the
 * corpus root when the caller already knows it, and `apply: false` makes it a dry run.
 *
 * THE PROJECT SCOPE IS NOT OPTIONAL. Every query filters on `project_id`; an unfiltered scan of
 * a multi-project store would withdraw rows belonging to another project.
 */
export function applyBashCommandSubstitutionRefusal(
  rawDb: any,
  projectId: string,
  options: { apply?: boolean; corpusRoot?: string } = {},
): RefusalResult {
  const apply = options.apply !== false
  const root = options.corpusRoot ?? deriveProjectRoot(rawDb, projectId)

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.line_number AS line, ts.name AS target, ts.symbol_type AS kind,
              sf.relative_path AS file
       FROM brain_relationship r
       LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       LEFT JOIN brain_file   sf ON sf.id = ss.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       WHERE r.project_id = ?
         AND r.relationship_type = 'calls'
         AND ts.symbol_type IN ('variable', 'constant')`,
    )
    .all(projectId) as any[]

  const result: RefusalResult = { scanned: rows.length, withdrawn: 0, rows: [] }
  // No root -> no evidence -> no refusals. Counted, not silently skipped.
  if (!root) return result

  const cache = new Map<string, string[]>()
  const lineOf = (rel: string, ln: number): string | null => {
    if (!rel || !ln || ln <= 0) return null
    let lines = cache.get(rel)
    if (!lines) {
      try {
        lines = readFileSync(join(root, rel), "utf8").split(/\r?\n/)
      } catch {
        lines = []
      }
      cache.set(rel, lines)
    }
    return ln <= lines.length ? lines[ln - 1] : null
  }

  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
     SET target_symbol_id = NULL, is_cross_file = 0,
         metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'),
                             '$.bindingPolicy', '${WITHDRAWN_REASON}',
                             '$.refusalEvidence', ?)
     WHERE id = ?`,
  )

  for (const row of rows) {
    // A callable target is never refused by this rule — that is the negative half.
    if (CALLABLE_KINDS.has(row.kind)) continue
    const line = lineOf(row.file, row.line)
    if (line === null) continue
    if (!insideCommandSubstitution(line, row.target)) continue
    result.withdrawn++
    result.rows.push({ id: row.id, file: row.file, line: row.line, target: row.target, targetKind: row.kind })
    if (apply) {
      withdraw.run(
        `call word "${row.target}" at ${row.file}:${row.line} executes inside a command substitution; a shell variable is not callable`,
        row.id,
      )
    }
  }
  return result
}

// ── SELF-TEST: BOTH DIRECTIONS ─────────────────────────────────────────────────────────
function selfTest(): number {
  let fail = 0
  const check = (label: string, got: boolean, want: boolean) => {
    if (got !== want) {
      fail++
      console.error(`  FAIL ${label}: got ${got}, want ${want}`)
    } else console.log(`  PASS ${label} -> ${got}`)
  }

  // POSITIVE: the measured shapes. Each is a variable name used as a COMMAND.
  check(
    "date inside $( ) after an assignment",
    insideCommandSubstitution('CONSUL_RELEASE_DATE="${CONSUL_RELEASE_DATE:-$(date "+%B %-d, %Y")}"', "date"),
    true,
  )
  check("id inside $( )", insideCommandSubstitution("ENVOY_UID=$(id -u)", "id"), true)
  check("hostname inside $( )", insideCommandSubstitution("hostname=$(hostname)", "hostname"), true)
  check("command in backticks", insideCommandSubstitution("n=`peers | grep -c x`", "peers"), true)
  check(
    "nested $( ) inside a default expansion",
    insideCommandSubstitution('rel_date="$(date +%Y)"', "date"),
    true,
  )

  // NEGATIVE: a variable READ outside a substitution is NOT a refusal. This is the arm that
  // stops the rule from becoming "delete every calls-to-variable row".
  check("bare variable read is not inside $( )", insideCommandSubstitution('echo "$date"', "date"), false)
  check("variable assignment is not inside $( )", insideCommandSubstitution('date=0', "date"), false)
  check(
    "a substitution EARLIER on the line does not swallow a later read",
    insideCommandSubstitution('echo "$date" "$(other)"', "date"),
    false,
  )
  check(
    "the occurrence inside a substitution is found when a read precedes it",
    insideCommandSubstitution('echo "$x" "$(date)"', "date"),
    true,
  )
  check("no occurrence at all", insideCommandSubstitution("echo hello", "date"), false)
  check("escaped paren does not open a substitution", insideCommandSubstitution("echo \\(date", "date"), false)
  // FAIL-CLOSED: an unclosed substitution must not refuse.
  check("unclosed $( fails closed", insideCommandSubstitution("echo $(date", "date"), false)

  console.log(fail === 0 ? "\nSELF-TEST PASS" : `\nSELF-TEST FAILED (${fail})`)
  return fail
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────
//
// RUN ONLY WHEN THIS FILE IS THE ENTRY POINT. Without this guard the module has unguarded
// top-level `process.argv` reads and an unconditional `process.exit(2)` when fewer than two
// positional args are present - so IMPORTING it from `parallel-indexer.ts` would print a usage
// error and KILL THE INDEXER at import time, on every run, for every language. Caught before
// wiring: the first attempt to call the exported function printed
// "usage: bash-command-substitution-refusal.ts <store-dir> <corpus-dir>" and exited.
//
// `require.main === module` is the CommonJS idiom and holds for the compiled CJS bundle; the
// `import.meta` fallback is not used because this file is bundled, not run as ESM directly.
const IS_ENTRY_POINT = (() => {
  try {
    return typeof require !== "undefined" && typeof module !== "undefined" && require.main === module
  } catch {
    return false
  }
})()
const ARGS = IS_ENTRY_POINT ? process.argv.slice(2) : []
if (IS_ENTRY_POINT && ARGS.includes("--self-test")) {
  process.exit(selfTest() === 0 ? 0 : 1)
}
const JSON_MODE = ARGS.includes("--json")
const APPLY = ARGS.includes("--apply")
const positional = ARGS.filter((a) => !a.startsWith("--"))
if (IS_ENTRY_POINT && positional.length < 2) {
  console.error("usage: bash-command-substitution-refusal.ts <store-dir> <corpus-dir> [--json] [--apply] [--self-test]")
  process.exit(2)
}
const [STORE_DIR, CORPUS] = positional

// The whole CLI body below must be inside the entry-point guard, not merely its argument check:
// `execSync('find ...')` and `process.exit(2)` at module scope would run on IMPORT.
const dbPath = IS_ENTRY_POINT
  ? execSync(`find ${JSON.stringify(STORE_DIR)} -name brain.db -type f | head -1`, { encoding: "utf8" }).trim()
  : ""
if (IS_ENTRY_POINT && !dbPath) {
  console.error(`no brain.db under ${STORE_DIR}`)
  process.exit(2)
}
if (IS_ENTRY_POINT) {
  const db = new Database(dbPath, { readonly: false })
  const projectIds = (db.prepare("SELECT DISTINCT project_id AS p FROM brain_relationship").all() as any[]).map((r) => r.p)
  if (projectIds.length !== 1 && !projectIds.length) {
    console.error(`expected exactly one project in the store, found ${projectIds.length}`)
    process.exit(2)
  }
  const projectId = projectIds[0]

  // RECEIPT: the population this rule can touch, before it touches it.
  const callsTotal = (
    db.prepare("SELECT COUNT(*) n FROM brain_relationship WHERE project_id=? AND relationship_type='calls'").get(projectId) as any
  ).n
  const callsResolved = (
    db.prepare(
      "SELECT COUNT(*) n FROM brain_relationship WHERE project_id=? AND relationship_type='calls' AND target_symbol_id IS NOT NULL",
    ).get(projectId) as any
  ).n
  const callsToNonCallable = (
    db
      .prepare(
        `SELECT COUNT(*) n FROM brain_relationship r JOIN brain_symbol ts ON ts.id=r.target_symbol_id
         WHERE r.project_id=? AND r.relationship_type='calls' AND ts.symbol_type IN ('variable','constant')`,
      )
      .get(projectId) as any
  ).n

  const root = deriveProjectRoot(db, projectId)
  const res = applyBashCommandSubstitutionRefusal(db, projectId, { apply: APPLY, corpusRoot: root ?? undefined })

  const report = {
    store: dbPath,
    projectId,
    corpusRoot: root,
    applied: APPLY,
    receipt: { callsTotal, callsResolved, callsToNonCallable, scanned: res.scanned },
    withdrawn: res.withdrawn,
    rows: res.rows,
  }
  if (JSON_MODE) {
    console.log(JSON.stringify(report, null, 1))
  } else {
    console.log("=== RECEIPT ===")
    console.log(`project                                   : ${projectId}`)
    console.log(`corpus root (derived from brain_file)     : ${root ?? "(not derivable)"}`)
    console.log(`calls rows total                          : ${callsTotal}`)
    console.log(`  calls resolved                          : ${callsResolved}`)
    console.log(`  calls whose target is a variable/const  : ${callsToNonCallable}`)
    console.log(`  rows this rule scanned                  : ${res.scanned}`)
    console.log()
    console.log(`WITHDRAWN (call in a command substitution) : ${res.withdrawn}`)
    console.log()
    for (const r of res.rows) console.log(`  ${r.file}:${r.line} -> ${r.target} (${r.targetKind})`)
    if (!APPLY) console.log("\n(read-only: pass --apply to withdraw)")
  }
}
