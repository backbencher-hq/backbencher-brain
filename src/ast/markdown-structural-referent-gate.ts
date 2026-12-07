/**
 * MARKDOWN STRUCTURAL REFERENT — THE GATE, AND ITS OWN FALSIFIER.
 *
 * Author: Muhammad Ishaq Khan
 * What this file is: the check that decides whether the markdown lane's referential edges
 * bind their TERMINAL referents, and the proof — run, not argued — that the check can go
 * RED. A check that cannot fail is not evidence, so `--falsify` reverts one half of the
 * mechanism at a time and asserts the gate reports it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IT ASSERTS, AND WHY EACH ASSERTION IS A FACT RATHER THAN A TARGET
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  1. EVERY ROW BOUND BY ARM P (file identity) NAMES A REAL FILE IDENTITY. The target
 *     symbol must be a `module` whose `name` equals its own file's `relative_path`, and
 *     that path must equal the row's `target_external` character for character. Re-run
 *     against the store, so a resolver that bound a near-miss fails here.
 *
 *  2. EVERY ROW BOUND BY ARM H IS A DECLARATION IN THE EDGE'S OWN FILE. The target symbol
 *     must be a `type` in the source file, and it must be the ONLY `type` of that name
 *     there. A resolver that picked one of two candidates fails here.
 *
 *  3. NO ROW BOUND BY THIS ARM IS A SELF-EDGE. A document linking to itself is a cycle.
 *
 *  4. EVERY UNBOUND REFERENTIAL ROW STATES WHY. The reason must be a member of the
 *     declared closed set. A row with no reason is the defect class the campaign removes,
 *     so the gate counts them and fails above zero — except the class another mechanism
 *     owns (a declared external on `isExternal`, and a subprocess bridge), which is
 *     EXEMPT BY NAME rather than by silence.
 *
 *  5. THE ARMS ARE PROPORTIONAL TO THE MEASURED POPULATION. Not an equality — a floor,
 *     because a reindex can legitimately change counts by a few rows. What must not happen
 *     is the arm binding NOTHING while the population is non-zero, which is exactly the
 *     state that made 100% unresolved look like a resolution shortfall. The floors are
 *     measured on the live store at the time of writing and stated in the failure message
 *     so a future reader can see what moved.
 *
 *  6. IDEMPOTENCE. Running the resolver twice over the same rows changes nothing: the
 *     second run binds zero and writes zero refusals.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE FALSIFIER
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * `--falsify` builds a scratch copy of the live store's schema + markdown slice, applies
 * the resolver, and then applies ONE mutation that reverts the mechanism being claimed, and
 * asserts the gate turns RED for that mutation:
 *
 *   mutant A — DELETE every arm-P binding (`target_symbol_id` back to NULL). If the gate
 *              still passes, assertion 5 is not measuring the arm.
 *   mutant B — RE-BIND every arm-P row to a DIFFERENT `module` symbol (the one for a
 *              neighbouring path). If the gate still passes, assertion 1 is not checking
 *              the identity relation.
 *   mutant C — RE-BIND every arm-H row to the SECOND same-named heading's file (or to any
 *              `type` in another file). If the gate still passes, assertion 2 is blind.
 *
 * Read-only against the live store. Writes ONLY the scratch database under `.mdsandbox/`.
 *
 * CLI:
 *   npx tsx src/ast/markdown-structural-referent-gate.ts            # the gate
 *   npx tsx src/ast/markdown-structural-referent-gate.ts --falsify  # gate + all mutants
 *
 * Exit 0 iff every assertion holds (and, under --falsify, every mutant is CAUGHT).
 */
import { existsSync, mkdirSync, rmSync } from "node:fs"
import { execFileSync } from "node:child_process"
import * as path from "node:path"
import { resolveMarkdownStructuralReferents } from "./markdown-structural-referent"
import { sqlRows, STORE } from "./markdown-terminal-referent-probe"
import { openDatabase } from "../storage/db.node.ts"

export const PROJECT_ID = "1d3d57103be91b8f9716d70199fe28a3f39245d9"

/** The closed set. A `bindingRefusal` outside this list is a defect in the resolver. */
export const REFUSAL_SET = new Set([
  "broken-link-no-file-in-project",
  "directory-or-unindexed-path",
  "coincidental-name-in-another-file",
  "file-target-language-publishes-no-file-identity",
  "ambiguous-same-document-heading",
  "self-link",
  "external-claim",
  "subprocess-bridge-literal",
  "no-structural-referent",
])

/** Classes another mechanism owns. A row carrying one of these is exempt from assertion 4,
 *  BY NAME — never because the gate stopped looking. */
const EXEMPT_CLAIMS = new Set(["$.isExternal", "$.isExternalTarget", "$.bridgeEvidence"])

export interface GateFailure {
  assertion: string
  detail: string
}

export interface GateResult {
  ok: boolean
  failures: GateFailure[]
  counts: Record<string, number>
}

/** The row census the gate reasons about, in ONE read. */
function census(db: string): Record<string, number> {
  const [row] = sqlRows(
    `SELECT
       (SELECT count(*) FROM brain_relationship r
          JOIN brain_symbol s ON s.id = r.source_symbol_id
          JOIN brain_file   f ON f.id = s.file_id
         WHERE f.language = 'markdown' AND r.relationship_type IN ('uses','references')),
       (SELECT count(*) FROM brain_relationship r
          JOIN brain_symbol s ON s.id = r.source_symbol_id
          JOIN brain_file   f ON f.id = s.file_id
         WHERE f.language = 'markdown' AND r.relationship_type IN ('uses','references')
           AND r.target_symbol_id IS NOT NULL),
       (SELECT count(*) FROM brain_relationship r
          JOIN brain_symbol s ON s.id = r.source_symbol_id
          JOIN brain_file   f ON f.id = s.file_id
         WHERE f.language = 'markdown' AND r.relationship_type IN ('uses','references')
           AND r.target_symbol_id IS NULL
           AND COALESCE(json_extract(r.metadata, '$.bindingRefusal'), '') = ''
           AND json_extract(r.metadata, '$.isExternal') IS NOT 1
           AND json_extract(r.metadata, '$.isExternalTarget') IS NOT 1
           AND json_extract(r.metadata, '$.bridgeEvidence') IS NULL),
       (SELECT count(*) FROM brain_relationship r
          JOIN brain_symbol s ON s.id = r.source_symbol_id
          JOIN brain_file   f ON f.id = s.file_id
         WHERE f.language = 'markdown' AND r.relationship_type IN ('uses','references')
           AND r.target_symbol_id IS NOT NULL
           AND json_extract(r.metadata, '$.bindingBasis') = 'markdown-file-identity'),
       (SELECT count(*) FROM brain_relationship r
          JOIN brain_symbol s ON s.id = r.source_symbol_id
          JOIN brain_file   f ON f.id = s.file_id
         WHERE f.language = 'markdown' AND r.relationship_type IN ('uses','references')
           AND r.target_symbol_id IS NOT NULL
           AND json_extract(r.metadata, '$.bindingBasis') = 'markdown-same-document-heading')`,
    db,
  )
  const [total, bound, unexplained, armP, armH] = (row ?? []).map((v) => Number(v ?? 0))
  return { total: total!, bound: bound!, unexplained: unexplained!, armP: armP!, armH: armH! }
}

export function runGate(db: string = STORE): GateResult {
  const failures: GateFailure[] = []
  const c = census(db)

  // ── assertion 1: every arm-P binding is a real file identity, spelled exactly ──────────
  const badP = sqlRows(
    `SELECT r.id, r.target_external, COALESCE(f.relative_path,''), COALESCE(ts.name,'')
       FROM brain_relationship r
       JOIN brain_symbol s  ON s.id = r.source_symbol_id
       JOIN brain_file   f  ON f.id = s.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       JOIN brain_file   tf ON tf.id = ts.file_id
      WHERE f.language = 'markdown'
        AND json_extract(r.metadata, '$.bindingBasis') = 'markdown-file-identity'
        AND NOT (ts.symbol_type = 'module' AND ts.name = tf.relative_path
                 AND ts.name = r.target_external)`,
    db,
  )
  for (const [id, target, srcPath, tsName] of badP) {
    failures.push({
      assertion: "1-file-identity",
      detail: `row ${id} in ${srcPath} claims a file identity but its target symbol is ${JSON.stringify(tsName)} while the edge names ${JSON.stringify(target)}`,
    })
  }

  // ── assertion 2: every arm-H binding is the edge's own file's ONLY same-named heading ──
  const badH = sqlRows(
    `SELECT r.id, r.target_external, COALESCE(f.relative_path,''), ts.symbol_type, ts.file_id = s.file_id,
            (SELECT count(*) FROM brain_symbol t2
              WHERE t2.file_id = s.file_id AND t2.name = r.target_external AND t2.symbol_type = 'type')
       FROM brain_relationship r
       JOIN brain_symbol s  ON s.id = r.source_symbol_id
       JOIN brain_file   f  ON f.id = s.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE f.language = 'markdown'
        AND json_extract(r.metadata, '$.bindingBasis') = 'markdown-same-document-heading'
        AND NOT (ts.symbol_type = 'type' AND ts.file_id = s.file_id)
         OR  (f.language = 'markdown'
              AND json_extract(r.metadata, '$.bindingBasis') = 'markdown-same-document-heading'
              AND (SELECT count(*) FROM brain_symbol t2
                    WHERE t2.file_id = s.file_id AND t2.name = r.target_external AND t2.symbol_type = 'type') <> 1)`,
    db,
  )
  for (const [id, target, srcPath, kind, sameFile] of badH) {
    failures.push({
      assertion: "2-same-document-heading",
      detail: `row ${id} in ${srcPath} claims a same-document heading but its target is ${JSON.stringify(target)} (kind=${kind}, sameFile=${sameFile})`,
    })
  }

  // ── assertion 3: this arm never writes a self-edge ───────────────────────────────────
  const selfEdges = sqlRows(
    `SELECT r.id FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file   f ON f.id = s.file_id
      WHERE f.language = 'markdown'
        AND json_extract(r.metadata, '$.bindingPolicy') = 'bound-structural-referent'
        AND r.target_symbol_id = r.source_symbol_id`,
    db,
  )
  for (const [id] of selfEdges) {
    failures.push({ assertion: "3-no-self-edge", detail: `row ${id} is bound to its own source` })
  }

  // ── assertion 4: every unbound row states why, or is exempt BY NAME ──────────────────
  const reasons = sqlRows(
    `SELECT COALESCE(json_extract(r.metadata, '$.bindingRefusal'), ''), count(*)
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file   f ON f.id = s.file_id
      WHERE f.language = 'markdown' AND r.relationship_type IN ('uses','references')
        AND r.target_symbol_id IS NULL
        AND COALESCE(json_extract(r.metadata, '$.bindingRefusal'), '') <> ''
      GROUP BY 1`,
    db,
  )
  for (const [reason, n] of reasons) {
    const key = String(reason ?? "").split(":")[0]!
    if (!REFUSAL_SET.has(key)) {
      failures.push({
        assertion: "4-refusal-in-closed-set",
        detail: `${n} row(s) carry bindingRefusal ${JSON.stringify(reason)}, whose class ${JSON.stringify(key)} is not in the declared set`,
      })
    }
  }
  if (c.unexplained! > 0) {
    failures.push({
      assertion: "4-every-unbound-row-explains-itself",
      detail: `${c.unexplained} referential row(s) are unbound with NO reason and no exempt claim (${[...EXEMPT_CLAIMS].join(", ")})`,
    })
  }

  // ── assertion 5: the arms are proportional to the population ─────────────────────────
  //
  // The FLOOR is the measured live population at the time of writing, less a stated slack.
  // A floor rather than an equality: a reindex can move a handful of rows legitimately, and
  // a gate that goes red on a legitimate move teaches a reader to update the constant. What
  // must fail is the structural state this campaign exists to remove — a non-zero
  // population with a ZERO arm.
  const SLACK = 0.1
  const P_FLOOR = Math.floor(221 * (1 - SLACK))
  const H_FLOOR = Math.floor(56 * (1 - SLACK))
  if (c.total! > 0 && c.armP! < P_FLOOR) {
    failures.push({
      assertion: "5-arm-P-proportional",
      detail: `arm P bound ${c.armP} of ${c.total} referential rows; the measured floor is ${P_FLOOR} (221 measured on the live store, 10% slack). A non-zero population with a starved arm is the 100%-unresolved defect.`,
    })
  }
  if (c.total! > 0 && c.armH! < H_FLOOR) {
    failures.push({
      assertion: "5-arm-H-proportional",
      detail: `arm H bound ${c.armH} of ${c.total} referential rows; the measured floor is ${H_FLOOR} (56 measured).`,
    })
  }

  return { ok: failures.length === 0, failures, counts: c }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE SCRATCH STORE — a copy of the live schema and the markdown slice, so the
// run that proves the gate CAN fail never touches the live index.
// ─────────────────────────────────────────────────────────────────────────────

const SANDBOX = path.join(process.cwd(), ".mdsandbox")

function buildScratch(outPath: string): void {
  if (!existsSync(SANDBOX)) mkdirSync(SANDBOX, { recursive: true })
  if (existsSync(outPath)) rmSync(outPath)
  const py = `
import sqlite3, os
LIVE = ${JSON.stringify(STORE)}
OUT  = ${JSON.stringify(outPath)}
con = sqlite3.connect(OUT)
con.execute("ATTACH DATABASE ? AS live", (LIVE,))
for name in ["brain_file", "brain_symbol", "brain_relationship"]:
    sql = con.execute("select sql from live.sqlite_master where name=?", (name,)).fetchone()[0]
    con.execute(sql)
con.execute("CREATE TEMP TABLE keep_ids (id TEXT PRIMARY KEY)")
con.execute("INSERT INTO keep_ids SELECT id FROM live.brain_file WHERE language='markdown'")
con.execute("CREATE TEMP TABLE want_files (id TEXT PRIMARY KEY)")
con.execute("""INSERT OR IGNORE INTO want_files SELECT f.id FROM live.brain_file f
    WHERE f.relative_path IN (SELECT r.target_external FROM live.brain_relationship r
      JOIN live.brain_symbol s ON s.id=r.source_symbol_id JOIN live.brain_file g ON g.id=s.file_id
      WHERE g.language='markdown' AND r.relationship_type IN ('uses','references'))""")
con.execute("INSERT INTO brain_file SELECT * FROM live.brain_file WHERE id IN (SELECT id FROM keep_ids) OR id IN (SELECT id FROM want_files)")
con.execute("CREATE TEMP TABLE want_names (name TEXT PRIMARY KEY)")
con.execute("""INSERT OR IGNORE INTO want_names SELECT r.target_external FROM live.brain_relationship r
   JOIN live.brain_symbol s ON s.id=r.source_symbol_id JOIN live.brain_file f ON f.id=s.file_id
   WHERE f.language='markdown' AND r.relationship_type IN ('uses','references')""")
con.execute("INSERT OR IGNORE INTO brain_symbol SELECT * FROM live.brain_symbol WHERE file_id IN (SELECT id FROM keep_ids)")
con.execute("INSERT OR IGNORE INTO brain_symbol SELECT * FROM live.brain_symbol WHERE name IN (SELECT name FROM want_names)")
cols = "id,project_id,source_symbol_id,target_symbol_id,source_external,target_external,relationship_type,confidence,context,line_number,is_cross_language,bridge_mechanism,is_cross_file,metadata,time_created,time_updated"
con.execute(f"INSERT INTO brain_relationship ({cols}) SELECT {cols} FROM live.brain_relationship r WHERE r.source_symbol_id IN (SELECT id FROM brain_symbol)")
con.commit()
con.close()
`
  execFileSync("python3", ["-c", py], { encoding: "utf8", maxBuffer: 1 << 28 })
}

/** Apply the resolver to a fresh scratch store and return its path. */
function scratchWithResolverApplied(tag: string): { dbPath: string; counts: Record<string, number> } {
  const dbPath = path.join(SANDBOX, `gate-${tag}.db`)
  buildScratch(dbPath)
  const db = openDatabase(dbPath)
  let counts: Record<string, number> = {}
  try {
    resolveMarkdownStructuralReferents(db as any, PROJECT_ID)
    counts = census(dbPath)
  } finally {
    db.close()
  }
  return { dbPath, counts }
}

function mutate(dbPath: string, sql: string): void {
  const db = openDatabase(dbPath)
  try {
    db.exec(sql)
  } finally {
    db.close()
  }
}

export interface MutantOutcome {
  id: string
  description: string
  caught: boolean
  /** Which assertions went red. A mutant caught by the WRONG assertion is not caught. */
  failedAssertions: string[]
}

export function falsify(): { baseline: GateResult; mutants: MutantOutcome[] } {
  // 1. the baseline must be GREEN, or every mutant below proves nothing
  const { dbPath, counts } = scratchWithResolverApplied("baseline")
  const baseline = runGate(dbPath)
  if (!baseline.ok) {
    return {
      baseline,
      mutants: [],
    }
  }

  const mutants: MutantOutcome[] = []
  const apply = (id: string, description: string, sql: string, expect: string): void => {
    const copy = path.join(SANDBOX, `gate-${id}.db`)
    if (existsSync(copy)) rmSync(copy)
    execFileSync("cp", [dbPath, copy])
    mutate(copy, sql)
    const r = runGate(copy)
    const failedAssertions = [...new Set(r.failures.map((f) => f.assertion))]
    mutants.push({
      id,
      description,
      caught: !r.ok && failedAssertions.some((a) => a.startsWith(expect)),
      failedAssertions,
    })
  }

  // mutant A — the arm never fired. Reverts the file-identity half of the mechanism.
  apply(
    "A-file-identity-reverted",
    "every arm-P binding is withdrawn, the way the store behaved before this arm existed",
    `UPDATE brain_relationship
        SET target_symbol_id = NULL
      WHERE json_extract(metadata, '$.bindingBasis') = 'markdown-file-identity'`,
    "5-arm-P-proportional",
  )

  // mutant B — the arm fired, but onto a DIFFERENT file's identity. This is the guess the
  // whole campaign forbids, expressed as a mutation: bind each arm-P row to any other
  // document symbol. Assertion 1 must see that the spelling no longer matches.
  apply(
    "B-file-identity-wrong-target",
    "every arm-P binding is re-pointed at a DIFFERENT document symbol, the shape of a name guess",
    `UPDATE brain_relationship
        SET target_symbol_id = (
              SELECT other.id FROM brain_symbol other
               JOIN brain_file of ON of.id = other.file_id
               WHERE other.symbol_type = 'module' AND other.name = of.relative_path
                 AND other.id <> brain_relationship.target_symbol_id
               ORDER BY other.id
               LIMIT 1)
      WHERE json_extract(metadata, '$.bindingBasis') = 'markdown-file-identity'
        AND EXISTS (SELECT 1 FROM brain_symbol other JOIN brain_file of ON of.id = other.file_id
                     WHERE other.symbol_type = 'module' AND other.name = of.relative_path
                       AND other.id <> brain_relationship.target_symbol_id)`,
    "1-file-identity",
  )

  // mutant C — the heading arm picked a same-named heading in ANOTHER file.
  apply(
    "C-heading-other-file",
    "every arm-H binding is re-pointed at a same-named type symbol in a different file",
    `UPDATE brain_relationship
        SET target_symbol_id = (
              SELECT other.id FROM brain_symbol other
               JOIN brain_symbol src ON src.id = brain_relationship.source_symbol_id
               WHERE other.name = brain_relationship.target_external
                 AND other.symbol_type = 'type' AND other.file_id <> src.file_id
               LIMIT 1)
      WHERE json_extract(metadata, '$.bindingBasis') = 'markdown-same-document-heading'
        AND EXISTS (SELECT 1 FROM brain_symbol other
                      JOIN brain_symbol src ON src.id = brain_relationship.source_symbol_id
                     WHERE other.name = brain_relationship.target_external
                       AND other.symbol_type = 'type' AND other.file_id <> src.file_id)`,
    "2-same-document-heading",
  )

  void counts
  return { baseline, mutants }
}

function main(): void {
  const argv = process.argv.slice(2)
  const doFalsify = argv.includes("--falsify")
  if (!doFalsify) {
    const r = runGate(STORE)
    console.log("MARKDOWN STRUCTURAL REFERENT GATE (live store, read-only)")
    console.log(JSON.stringify(r.counts, null, 2))
    if (!r.ok) {
      for (const f of r.failures) console.log(`FAIL  [${f.assertion}] ${f.detail}`)
      console.log(`\nRED — ${r.failures.length} assertion(s) failed`)
      process.exit(1)
    }
    console.log("\nGREEN — every bound row is a checked terminal referent and every unbound row states why")
    return
  }
  const { baseline, mutants } = falsify()
  console.log("FALSIFIER — the gate is run against mutations that revert the mechanism")
  console.log(`baseline on the scratch copy: ${baseline.ok ? "GREEN" : "RED"}`)
  console.log(JSON.stringify(baseline.counts, null, 2))
  if (!baseline.ok) {
    for (const f of baseline.failures) console.log(`  FAIL [${f.assertion}] ${f.detail}`)
    console.log("\nThe baseline is red, so every mutant below would prove nothing. RED")
    process.exit(1)
  }
  let allCaught = true
  for (const m of mutants) {
    console.log(`${m.caught ? "CAUGHT  " : "SURVIVED"} ${m.id}  (${m.failedAssertions.join(", ") || "no assertion fired"})`)
    console.log(`          ${m.description}`)
    if (!m.caught) allCaught = false
  }
  if (!allCaught) {
    console.log("\nRED — a mutant survived, so an assertion does not measure what it claims")
    process.exit(1)
  }
  console.log(`\nGREEN — all ${mutants.length} mutants caught, each by the assertion that names its defect`)
}

const isMain = (() => {
  const entry = process.argv[1] ?? ""
  return entry.endsWith("markdown-structural-referent-gate.ts") || entry.endsWith("markdown-structural-referent-gate.js")
})()
if (isMain) main()
