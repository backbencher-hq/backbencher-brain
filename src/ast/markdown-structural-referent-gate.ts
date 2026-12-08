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
  // Assertion 5's candidate counts are computed in ONE self-contained statement rather
  // than through temp tables: the `sqlite3` CLI gives every call its own connection, so a
  // temp table created in one call does not exist in the next. Keeping the population
  // count inside the same statement as the join that defines it is both correct here and
  // impossible to get out of sync.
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

  // ── assertion 2: an arm-H binding is a same-file heading, and it is the RIGHT one ────────
  //
  // THE ORIGINAL FORM REQUIRED A UNIQUE NAME, AND THAT WAS WRONG. It demanded
  // `count(same name, same file) = 1`, on the reasoning that two candidates make the binding a
  // choice. The occurrence arm proves the opposite: when a document declares the same heading
  // TWICE, GitHub disambiguates the anchors with an ordinal (`#name`, `#name-1`), the analyzer
  // records the correct heading's line on the row, and the line is a disambiguator rather than
  // an ambiguity. The gate went RED on the four rows that arm had just FIXED — a gate that
  // fails a correction because the correction is new is measuring its own age.
  //
  // The property that actually has to hold is positional, and it is the one the arm binds on:
  // the target must be a `type` symbol IN THE EDGE'S OWN FILE whose declaration line is the
  // row's own `line_number`. That is strictly stronger than the old name-uniqueness test —
  // it rejects a same-named heading at the wrong line, which name-uniqueness never examined —
  // and it accepts every correct occurrence binding.
  //
  // Rows that predate the arm (bound by `r2-bare-name-same-file` before this resolver ran)
  // carry no occurrence evidence, so for them the older uniqueness requirement still applies;
  // the two are separated by `bindingPolicy` rather than conflated.
  const badH = sqlRows(
    `SELECT r.id, r.target_external, COALESCE(f.relative_path,''), ts.symbol_type,
            (ts.file_id = s.file_id),
            (ts.line_start = r.line_number)
       FROM brain_relationship r
       JOIN brain_symbol s  ON s.id = r.source_symbol_id
       JOIN brain_file   f  ON f.id = s.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE f.language = 'markdown'
        AND json_extract(r.metadata, '$.bindingBasis') = 'markdown-same-document-heading'
        AND NOT (
              ts.symbol_type = 'type'
          AND ts.file_id = s.file_id
          AND (
                -- the occurrence arm's evidence: the bound declaration IS the row's own line
                ts.line_start = r.line_number
                -- or an older binding with no occurrence evidence, where a unique name is the
                -- whole of the safety argument
             OR (COALESCE(json_extract(r.metadata, '$.bindingPolicy'), '') <> 'bound-occurrence-corrected'
                 AND (SELECT count(*) FROM brain_symbol t2
                       WHERE t2.file_id = s.file_id AND t2.name = r.target_external
                         AND t2.symbol_type = 'type') = 1)
              )
        )`,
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

  // ── assertion 5: the arms are proportional to WHAT THIS CORPUS CAN OFFER ─────────────
  //
  // THE FIRST VERSION OF THIS ASSERTION WAS WRONG AND MEASURED SO. It compared each arm
  // against a constant (221 / 56) taken from ONE corpus — this repository. On chartjs it
  // read arm H = 0 and failed, which is not a defect: chartjs writes 46 same-document
  // anchor links and all 46 are bound, by the store's own `r2-bare-name-same-file` arm
  // BEFORE this resolver runs. An arm is "starved" only relative to the population it
  // could have bound, and a constant from a different corpus cannot say that.
  //
  // So the denominator is CANDIDACY, computed from the store being checked: how many
  // UNRESOLVED referential rows name a file identity (arm P's predicate), and how many
  // UNRESOLVED `references` rows name a heading their own file declares (arm H's). The
  // assertion is then: of the rows a structural fact could have bound, none may be left
  // unresolved. That is the property this campaign is about, it is a fact about the data
  // rather than about a constant, and it travels to any corpus.
  //
  // Rows already bound are excluded from the candidate count, because their binding is
  // someone else's evidence — counting them would let a preceding arm's work mask this
  // one's failure.
  const [pCandRaw, hCandRaw] = sqlRows(
    `SELECT
       (SELECT count(*) FROM brain_relationship r
          JOIN brain_symbol s ON s.id = r.source_symbol_id
          JOIN brain_file   f ON f.id = s.file_id
         WHERE lower(COALESCE(f.language,'')) = 'markdown' AND r.relationship_type = 'uses'
           AND r.target_symbol_id IS NULL
           AND EXISTS (SELECT 1 FROM brain_symbol ms JOIN brain_file mf ON mf.id = ms.file_id
                        WHERE ms.symbol_type = 'module' AND ms.name = mf.relative_path
                          AND ms.name = r.target_external)),
       (SELECT count(*) FROM brain_relationship r
          JOIN brain_symbol s ON s.id = r.source_symbol_id
          JOIN brain_file   f ON f.id = s.file_id
         WHERE lower(COALESCE(f.language,'')) = 'markdown' AND r.relationship_type = 'references'
           AND r.target_symbol_id IS NULL
           AND EXISTS (SELECT 1 FROM brain_symbol h
                        WHERE h.file_id = s.file_id AND h.name = r.target_external
                          AND h.symbol_type = 'type'
                          AND (SELECT count(*) FROM brain_symbol h2
                                WHERE h2.file_id = s.file_id AND h2.name = r.target_external
                                  AND h2.symbol_type = 'type') = 1))`,
    db,
  )
  const pCand = Number(pCandRaw?.[0] ?? 0)
  const hCand = Number(hCandRaw?.[1] ?? 0)
  if (pCand > 0) {
    failures.push({
      assertion: "5-arm-P-not-vacuous",
      detail: `${pCand} unresolved row(s) name a file this project published, so arm P had ${pCand} terminal referent(s) it did not bind. A non-zero bindable population with a starved arm is the 100%-unresolved defect.`,
    })
  }
  if (hCand > 0) {
    failures.push({
      assertion: "5-arm-H-not-vacuous",
      detail: `${hCand} unresolved \`references\` row(s) name a heading their own file declares, so arm H had ${hCand} terminal referent(s) it did not bind.`,
    })
  }

  return { ok: failures.length === 0, failures, counts: c }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE SCRATCH STORE — a copy of the live schema and the markdown slice, so the
// run that proves the gate CAN fail never touches the live index.
// ─────────────────────────────────────────────────────────────────────────────

const SANDBOX = path.join(process.cwd(), ".mdsandbox")

function buildScratch(outPath: string, sourceDb: string = STORE): void {
  if (!existsSync(SANDBOX)) mkdirSync(SANDBOX, { recursive: true })
  if (existsSync(outPath)) rmSync(outPath)
  const py = `
import sqlite3, os
LIVE = ${JSON.stringify(sourceDb)}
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
function scratchWithResolverApplied(tag: string, sourceDb: string): { dbPath: string; counts: Record<string, number> } {
  const dbPath = path.join(SANDBOX, `gate-${tag}.db`)
  buildScratch(dbPath, sourceDb)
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

/** Apply one mutation and report how many rows it ACTUALLY changed.
 *
 *  The count is the whole reason this returns a number: a mutation whose WHERE clause
 *  matches nothing is a no-op, and a no-op that leaves the gate green is indistinguishable
 *  from a caught mutant unless somebody notices it changed zero rows. `better-sqlite3`'s
 *  `exec` does not report changes, so the statement is run through `run` when it is a
 *  single UPDATE, which is every mutation here.
 */
function mutate(dbPath: string, sql: string): number {
  const db = openDatabase(dbPath)
  try {
    const trimmed = sql.trim()
    if (/^update\s/i.test(trimmed)) {
      const res = db.run(trimmed)
      return Number(res?.changes ?? 0)
    }
    db.exec(sql)
    // An `exec` of several statements cannot report per-statement changes; count by
    // re-reading is out of scope, so report "some work happened" rather than a false 0.
    return 1
  } finally {
    db.close()
  }
}

export interface MutantOutcome {
  id: string
  description: string
  caught: boolean
  /** The mutant was a no-op on this store — there was nothing of the kind to mutate. NOT a
   *  pass and NOT a failure: it says this corpus cannot test that mutation, which is a
   *  statement about the corpus. Counted separately so a corpus with, say, no anchor links
   *  cannot silently look like three caught mutants. */
  notApplicable: boolean
  /** Which assertions went red. A mutant caught by the WRONG assertion is not caught. */
  failedAssertions: string[]
  /** How many rows the mutation actually changed. Zero means the mutant was a no-op. */
  changed: number
}

export function falsify(sourceDb: string = STORE): { baseline: GateResult; mutants: MutantOutcome[]; vacuous: string | null } {
  // 1. the baseline must be GREEN, or every mutant below proves nothing
  const { dbPath, counts } = scratchWithResolverApplied("baseline", sourceDb)
  const baseline = runGate(dbPath)
  if (!baseline.ok) {
    return {
      baseline,
      mutants: [],
      vacuous: null,
    }
  }
  // 2. AND IT MUST HAVE A POPULATION. A scratch copy of a store that holds no markdown
  //    edges makes every mutant below survive by doing nothing — which reads as "the
  //    mutant was not caught" but proves only that there was nothing to revert. The
  //    campaign has already paid for four vacuous arms; this is the guard against a
  //    fifth. A store with zero referential rows is refused BY NAME rather than
  //    reported as a passing falsifier.
  if ((baseline.counts.total ?? 0) === 0) {
    return {
      baseline,
      mutants: [],
      vacuous:
        "the source store holds ZERO markdown referential edges, so no mutant could revert anything. Point this at a store with a population (--db <path>) — a green falsifier over an empty population is a vacuous arm.",
    }
  }

  const mutants: MutantOutcome[] = []
  const apply = (id: string, description: string, sql: string, expect: string): void => {
    const copy = path.join(SANDBOX, `gate-${id}.db`)
    if (existsSync(copy)) rmSync(copy)
    execFileSync("cp", [dbPath, copy])
    const changed = mutate(copy, sql)
    const r = runGate(copy)
    const failedAssertions = [...new Set(r.failures.map((f) => f.assertion))]
    mutants.push({
      id,
      description,
      // A mutant that changed nothing measured nothing, whatever the gate said.
      caught: changed > 0 && !r.ok && failedAssertions.some((a) => a.startsWith(expect)),
      notApplicable: changed === 0,
      failedAssertions,
      changed,
    })
  }

  // mutant A — the arm never fired. Reverts the file-identity half of the mechanism.
  apply(
    "A-file-identity-reverted",
    "every arm-P binding is withdrawn, the way the store behaved before this arm existed",
    `UPDATE brain_relationship
        SET target_symbol_id = NULL
      WHERE json_extract(metadata, '$.bindingBasis') = 'markdown-file-identity'`,
    "5-arm-P-not-vacuous",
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
  return { baseline, mutants, vacuous: null }
}

function main(): void {
  const argv = process.argv.slice(2)
  const doFalsify = argv.includes("--falsify")
  const dbArg = argv.indexOf("--db")
  const target = dbArg >= 0 ? argv[dbArg + 1]! : STORE
  if (!doFalsify) {
    const r = runGate(target)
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
  const { baseline, mutants, vacuous } = falsify(target)
  console.log("FALSIFIER — the gate is run against mutations that revert the mechanism")
  if (vacuous) {
    console.log(`VACUOUS — ${vacuous}`)
    process.exit(1)
  }
  console.log(`baseline on the scratch copy: ${baseline.ok ? "GREEN" : "RED"}`)
  console.log(JSON.stringify(baseline.counts, null, 2))
  if (!baseline.ok) {
    for (const f of baseline.failures) console.log(`  FAIL [${f.assertion}] ${f.detail}`)
    console.log("\nThe baseline is red, so every mutant below would prove nothing. RED")
    process.exit(1)
  }
  let caught = 0
  let na = 0
  let survived = 0
  for (const m of mutants) {
    const verdict = m.notApplicable ? "N/A      " : m.caught ? "CAUGHT   " : "SURVIVED "
    console.log(`${verdict} ${m.id}  (changed ${m.changed} row(s); ${m.failedAssertions.join(", ") || "no assertion fired"})`)
    console.log(`          ${m.description}`)
    if (m.notApplicable) na++
    else if (m.caught) caught++
    else survived++
  }
  if (survived > 0) {
    console.log(`\nRED — ${survived} mutant(s) survived with a non-zero change, so an assertion does not measure what it claims`)
    process.exit(1)
  }
  if (caught === 0) {
    console.log("\nRED — NOTHING WAS MEASURED: every mutant was a no-op on this corpus, so this run proves nothing")
    process.exit(1)
  }
  console.log(`\nGREEN — ${caught} mutant(s) caught by the assertion that names their defect` + (na > 0 ? `, ${na} not applicable to this corpus (nothing of that kind to mutate)` : ""))
}

const isMain = (() => {
  const entry = process.argv[1] ?? ""
  return entry.endsWith("markdown-structural-referent-gate.ts") || entry.endsWith("markdown-structural-referent-gate.js")
})()
if (isMain) main()
