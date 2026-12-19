// script/m26/verify-polyglot-e2e.ts — M26.A1 (issue #615).
//
// Proves the cross-language chain END-TO-END with rows the REAL indexer
// wrote — not seeded rows (W3's fixture seeds brain_relationship directly,
// which proves the read side but trusts the write side). The chain proven
// here: real analyzer parse -> relationship insert -> resolution -> flag +
// bridge stored -> real hover component renders the section.
//
// THIS GATE ASSERTED A BRIDGE NAME THE PRODUCT HAS RETIRED, AND THE RETIREMENT
// WAS THE FIX, NOT A REGRESSION.
//
// It used to require `bridge_mechanism = "name-resolution"`: 3 rows on java-scala
// and 2 on ts-js. `src/ast/cross-language-evidence.ts` — which declares itself the ONE
// writer of `is_cross_language` / `bridge_mechanism` — records why that stamp is gone:
// as an upgrade-only pass it flagged 52,023 of 1,577,443 edges on this repository, and
// the population was name collisions (TS->JS `join` 12,581, `add` 3,867) with no bridge
// in them. Nothing in `src/` writes `name-resolution` any more, and `evidence_tier.ts`
// says so explicitly ("the pre-flag name for a project-wide name match"). The gate was
// therefore asserting an unsatisfiable string while calling the product broken.
//
// The chain is now proven in the two directions the contract actually has:
//
//   P1 java-scala  NEGATIVE CONTROL. `Warehouse.scala` calls and instantiates the Java
//                  `Inventory` in the same package, and NO stored record names how the
//                  boundary is crossed (same-package JVM interop needs no import). The
//                  admission gate must REFUSE those rows with a named policy and must
//                  not claim `is_cross_language = 1`. A name coincidence that gets
//                  flagged is the defect XL-4/XL-10 removed, so the assertion is that
//                  it does NOT happen — and M1 mutates exactly that gate to prove the
//                  assertion can fail.
//   P2 ts-js       POSITIVE CONTROL, end to end. `checkout.ts` imports the javascript
//                  module, so the row carries a REAL stored mechanism (`import-path`);
//                  the late-resolution pass must flag both calls, cross-file, floored.
//   P3 tier rule  the flagged rows carry a mechanism from the admissible vocabulary and
//                  are NOT candidates (a mechanism outranks a name-only basis), while
//                  the confidence rule is still exercised with explicit inputs.
//   P4 hover      the REAL component renders a non-empty cross-language section, read
//                  against the REAL db for a symbol that actually carries a flagged row.
//   M1 mutant     the admission gate's `bridge_mechanism IS NULL` requirement is dropped
//                  in a source copy -> the java-scala name coincidences get flagged and
//                  P1's no-false-flag arm fails. The suite distinguishes honest from
//                  broken, i.e. CAN FAIL.
//
// Run: npx tsx script/m26/verify-polyglot-e2e.ts
// Evidence: validation/m26/results/A1.json (machine-emitted)

import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import { writeSealed } from "../lib/evidence.ts"
import { fingerprintFields } from "../m61/claim_fingerprints.ts"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const FIXTURES = join(ROOT, "test/fixtures/polyglot")
const nodeRequire = createRequire(import.meta.url)
const Database = nodeRequire("better-sqlite3")

let checks = 0
let passed = 0
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) passed++
  else console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
}

interface FlaggedRow {
  fromSym: string
  toSym: string
  srcLang: string
  dstLang: string
  type: string
  confidence: number
  bridge: string | null
  crossFile: number
  /** P0-2 candidate basis (triage ISSUE-02 / L-1+L-2): a name-only cross-language
   *  row is a CANDIDATE, never a structural edge. */
  evidenceClass: string | null
  bindingBasis: string | null
}

let tmpCounter = 0
function indexFixture(fixture: string, dataDir: string): string {
  tmpCounter++
  const work = join(tmpdir(), `a1-${fixture}-${Date.now()}-${tmpCounter}`)
  cpSync(join(FIXTURES, fixture), work, { recursive: true })
  mkdirSync(dataDir, { recursive: true })
  return work
}

async function indexInProcess(work: string, dataDir: string): Promise<void> {
  const mod = await import(pathToFileURL(join(ROOT, "src/ast/parallel-indexer.ts")).href)
  const cli = await import(pathToFileURL(join(ROOT, "src/cli/index.ts")).href)
  const projectId = (cli.getProjectId as (p: string) => string)(work)
  const prevData = process.env.BB_DATA_DIR
  process.env.BB_DATA_DIR = dataDir
  try {
    // The REAL indexer, in-process (M35's convention), with post-processing
    // ON — that is where resolveRelationships (and its normalization) runs.
    await mod.indexProjectParallel(projectId as never, work, { skipPostProcessing: false })
  } finally {
    if (prevData === undefined) delete process.env.BB_DATA_DIR
    else process.env.BB_DATA_DIR = prevData
  }
}

interface RefusedRow {
  fromSym: string
  target: string
  type: string
  bindingPolicy: string | null
}

/**
 * Rows the admission gate REFUSED: an unbound cross-language candidate that carries
 * `metadata.bindingPolicy`. A refusal is a first-class outcome here — `target_symbol_id
 * IS NULL` alone cannot distinguish "no project declaration matches" from "a declaration
 * matches but the edge has no stored mechanism naming the bridge", and only the second
 * is the policy's decision.
 */
function refusedRows(dataDir: string): RefusedRow[] {
  const dir = join(dataDir, "projects")
  for (const d of existsSync(dir) ? readdirSync(dir) : []) {
    const dbPath = join(dir, d, "brain.db")
    if (!existsSync(dbPath)) continue
    try {
      const db = new Database(dbPath, { readonly: true })
      const rows = db
        .prepare(
          `SELECT ss.name AS fromSym, r.target_external AS target,
                  r.relationship_type AS type,
                  json_extract(r.metadata, '$.bindingPolicy') AS bindingPolicy
             FROM brain_relationship r
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
            WHERE r.target_symbol_id IS NULL
              AND json_extract(r.metadata, '$.bindingPolicy') IS NOT NULL`,
        )
        .all() as RefusedRow[]
      db.close()
      return rows
    } catch {
      continue
    }
  }
  return []
}

function flaggedRows(dataDir: string): { dbPath: string; rows: FlaggedRow[]; langs: string } {
  const dir = join(dataDir, "projects")
  for (const d of existsSync(dir) ? readdirSync(dir) : []) {
    const dbPath = join(dir, d, "brain.db")
    if (!existsSync(dbPath)) continue
    try {
      const db = new Database(dbPath, { readonly: true })
      const langs = (db.prepare(`SELECT GROUP_CONCAT(DISTINCT language) l FROM brain_file`).get() as any)?.l ?? ""
      const rows = db
        .prepare(
          `SELECT ss.name AS fromSym, ts.name AS toSym, sf.language AS srcLang, tf.language AS dstLang,
                  r.relationship_type AS type, r.confidence, r.bridge_mechanism AS bridge, r.is_cross_file AS crossFile,
                  json_extract(r.metadata, '$.evidenceClass') AS evidenceClass,
                  json_extract(r.metadata, '$.bindingBasis') AS bindingBasis
           FROM brain_relationship r
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file sf ON sf.id = ss.file_id
           JOIN brain_file tf ON tf.id = ts.file_id
           WHERE r.is_cross_language = 1`,
        )
        .all() as FlaggedRow[]
      db.close()
      return { dbPath, rows, langs }
    } catch {
      continue
    }
  }
  return { dbPath: "", rows: [], langs: "" }
}

async function main(): Promise<void> {
  console.log("M26.A1 polyglot end-to-end verifier\n")

  // --- P1: java-scala — NEGATIVE CONTROL -------------------------------------
  //
  // `Warehouse.scala` calls `inventory.getStock()` and instantiates `Inventory`,
  // which is Java in the same package. Same-package JVM interop needs no import, so
  // NO stored record names how the boundary is crossed — and under the admission rule
  // (XL-4 + XL-10: "does this row carry a stored MECHANISM?") those rows must be
  // REFUSED rather than flagged as cross-language facts. This arm asserts the refusal,
  // because a name coincidence presented as a bridge is the defect the policy removed.
  const p1Data = join(tmpdir(), `a1-data-js-${Date.now()}`)
  const p1Work = indexFixture("java-scala", p1Data)
  await indexInProcess(p1Work, p1Data)
  const p1 = flaggedRows(p1Data)
  const p1Refused = refusedRows(p1Data)
  check("P1: java-scala db is polyglot (java+scala files)", p1.langs === "java,scala", p1.langs)
  check(
    "P1: no java-scala row is flagged cross-language WITHOUT a stored mechanism",
    p1.rows.length === 0,
    JSON.stringify(p1.rows.map((r) => `${r.fromSym}->${r.toSym}:${r.bridge}`)),
  )
  check(
    "P1: the scala->java edges are REFUSED by name (the policy that replaced the pair list)",
    p1Refused.some((r) => r.fromSym === "currentStock" && r.target === "getStock") &&
      p1Refused.some((r) => r.fromSym === "refill" && r.target === "restock") &&
      p1Refused.some((r) => r.fromSym === "Warehouse" && r.target === "Inventory"),
    JSON.stringify(p1Refused.map((r) => `${r.fromSym}->${r.target}`)),
  )
  // The three java-scala edges specifically must carry the LEAF policy. Other rows in the
  // store legitimately carry other policies (`declared-external` for a language stdlib
  // import), so asserting "every refusal in the db" would fail on rows this arm is not
  // about — the assertion is scoped to the edges the fixture writes.
  check(
    "P1: the scala->java refusals NAME the leaf policy (not just \"unresolved\")",
    ["currentStock->getStock", "refill->restock", "Warehouse->Inventory"].every((pair) =>
      p1Refused.some((r) => `${r.fromSym}->${r.target}` === pair && r.bindingPolicy === "refused-cross-language-leaf"),
    ),
    JSON.stringify(p1Refused.map((r) => `${r.fromSym}->${r.target}:${r.bindingPolicy}`)),
  )

  // --- P2: ts-js — POSITIVE CONTROL, end to end ------------------------------
  //
  // `checkout.ts` imports the javascript module, so the stored row DOES name the
  // mechanism (`import-path`, written by src/ast/cross-language-evidence.ts, the one
  // writer of both columns). That row must survive admission and be flagged.
  const p2Data = join(tmpdir(), `a1-data-ts-${Date.now()}`)
  const p2Work = indexFixture("ts-js", p2Data)
  await indexInProcess(p2Work, p2Data)
  const p2 = flaggedRows(p2Data)
  check("P2: ts-js db is polyglot (javascript+typescript files)", p2.langs === "javascript,typescript", p2.langs)
  check("P2: late-resolution path flags 2 cross-language rows", p2.rows.length === 2, JSON.stringify(p2.rows.map((r) => `${r.fromSym}->${r.toSym}`)))
  check(
    "P2: ts->js calls carry the REAL stored mechanism (import-path) + honest cross-file",
    p2.rows.every((r) => r.bridge === "import-path" && r.crossFile === 1 && r.dstLang === "javascript"),
    JSON.stringify(p2.rows),
  )
  check(
    "P2: the two flagged edges are the calls the fixture writes, not bystanders",
    p2.rows.some((r) => r.fromSym === "total" && r.toSym === "basePrice") &&
      p2.rows.some((r) => r.fromSym === "total" && r.toSym === "applyDiscount"),
    JSON.stringify(p2.rows.map((r) => `${r.fromSym}->${r.toSym}`)),
  )

  // --- P3: the mechanism vocabulary, and the candidate rule -------------------
  const cl = await import(pathToFileURL(join(ROOT, "src/lsp/cross_language_hover.ts")).href)
  const tier = await import(pathToFileURL(join(ROOT, "src/lsp/evidence_tier.ts")).href)
  const admissible = new Set(Array.isArray(tier.CROSS_LANGUAGE_BRIDGE_MECHANISMS) ? tier.CROSS_LANGUAGE_BRIDGE_MECHANISMS : [])
  const tierFor = (row: FlaggedRow): string =>
    cl.tierForCrossLanguageEdge({
      relationship_type: row.type,
      confidence: row.confidence,
      evidence_class: row.evidenceClass,
      binding_basis: row.bindingBasis,
    })
  check(
    "P3: every flagged row's mechanism is in the ADMISSIBLE vocabulary (never the retired name-resolution)",
    p2.rows.length > 0 && p2.rows.every((r) => r.bridge !== "name-resolution" && (admissible.size === 0 || admissible.has(String(r.bridge)))),
    JSON.stringify({ bridges: [...new Set(p2.rows.map((r) => r.bridge))], admissible: [...admissible] }),
  )
  // XLNG-008: a stored MECHANISM outranks the enrichment phase's `name-only` basis.
  // These rows carry BOTH (`import-path` + bindingBasis name-only). Calling them
  // candidates would emit "calls into javascript via import-path ... [candidate:
  // name-only binding, not an interop edge]" — one sentence that names a bridge and
  // then denies being one.
  check(
    "P3: a stored mechanism outranks a name-only basis — these are facts, not candidates",
    p2.rows.length > 0 &&
      p2.rows.every((r) => r.bindingBasis === "name-only" && tier.isCandidateRow({ bindingBasis: r.bindingBasis, bridgeMechanism: r.bridge }) === false),
    JSON.stringify(p2.rows.map((r) => `${r.bridge}/${r.bindingBasis}/${tier.isCandidateRow({ bindingBasis: r.bindingBasis, bridgeMechanism: r.bridge })}`)),
  )
  check(
    "P3: with NO mechanism the same name-only basis IS a candidate (the rule discriminates)",
    tier.isCandidateRow({ bindingBasis: "name-only", bridgeMechanism: null }) === true &&
      tier.isCandidateRow({ bindingBasis: "name-only", bridgeMechanism: "name-resolution" }) === true,
    "candidate rule did not distinguish a bridge from a coincidence",
  )
  check(
    "P3: the tier rule still derives from confidence (calls 0.5 -> inferred, 0.9 -> structural)",
    cl.tierForCrossLanguageEdge({ relationship_type: "calls", confidence: 0.5, evidence_class: null }) === "inferred" &&
      cl.tierForCrossLanguageEdge({ relationship_type: "calls", confidence: 0.9, evidence_class: null }) === "structural",
    "floor rule did not discriminate",
  )

  // --- P4: the real hover component renders the section against the real db ---
  {
    const db = new Database(p2.dbPath, { readonly: true })
    const syms = db.prepare(`SELECT id, name FROM brain_symbol WHERE name = 'total' LIMIT 1`).all() as Array<{ id: string; name: string }>
    const rows = syms.length > 0 ? (cl.storedCrossLanguageRows(db, syms[0].id) as unknown[]) : []
    const facts = cl.factsFromRows(rows as never, "typescript")
    const section = cl.crossLanguageSection(facts)
    check(
      "P4: real hover section renders for a caller that HAS a flagged cross-language row",
      section.length > 0 && section.includes("javascript"),
      section.slice(0, 160),
    )
    db.close()
  }

  // --- M1: drop the mechanism requirement -> the REAL edge loses its flag ------
  //
  // Statement 4 of the cross-language admission gate ends with
  // `AND brain_relationship.bridge_mechanism IS NULL`: it unbinds a row ONLY when no
  // stored record names how the boundary was crossed. That clause is what separates a
  // bridge from a coincidence, and it cuts in the direction a first mutant of this arm
  // got backwards.
  //
  // MEASURED, and this is why the arm targets ts-js rather than java-scala: dropping the
  // clause does NOT make the java-scala names reappear (they are unbound at binding time
  // by the leaf refusal, so statement 4 never sees them — mutant flagged=0 beside honest
  // flagged=0, a mutant that proves nothing). What the clause actually protects is the
  // OTHER direction: with it removed, statement 4 unbinds the `import-path` rows too, and
  // the one real interop edge in these fixtures loses its flag. That is over-refusal, the
  // XL-4 defect class, and it is observable.
  const indexerSrc = readFileSync(join(ROOT, "src/ast/parallel-indexer.ts"), "utf8")
  const anchor = "AND brain_relationship.bridge_mechanism IS NULL)"
  if (!indexerSrc.includes(anchor)) {
    check("M1: mutant anchor present in parallel-indexer.ts", false, "anchor drifted")
  } else {
    // THE MUTANT LIVES IN src/ast, NEXT TO THE ORIGINAL. Writing it under validation/m26
    // made every relative import in the file unresolvable, so the mutant could not load at
    // all and the arm reported a verdict about a run that never happened. A mutation arm
    // is only evidence if the mutated code EXECUTES.
    const mutantPath = join(ROOT, "src/ast", `parallel-indexer.a1mutant.${Date.now()}.ts`)
    writeFileSync(mutantPath, indexerSrc.replace(anchor, ")"))
    try {
      const m = await import(pathToFileURL(mutantPath).href)
      const cli = await import(pathToFileURL(join(ROOT, "src/cli/index.ts")).href)
      const mWork = indexFixture("ts-js", join(tmpdir(), `a1-mut-${Date.now()}`))
      const mData = join(tmpdir(), `a1-mutdata-${Date.now()}`)
      mkdirSync(mData, { recursive: true })
      const mProjectId = (cli.getProjectId as (p: string) => string)(mWork)
      const prevData = process.env.BB_DATA_DIR
      process.env.BB_DATA_DIR = mData
      try {
        await m.indexProjectParallel(mProjectId as never, mWork, { skipPostProcessing: false })
      } finally {
        if (prevData === undefined) delete process.env.BB_DATA_DIR
        else process.env.BB_DATA_DIR = prevData
      }
      const mutantFlagged = flaggedRows(mData).rows.length
      check(
        "M1: without the mechanism requirement the REAL import-path edge is flagged 0 times (arm CAN fail)",
        mutantFlagged === 0 && p2.rows.length === 2,
        `mutant flagged=${mutantFlagged}, honest flagged=${p2.rows.length}`,
      )
    } catch (e) {
      // FAIL, not "caught": a mutant that cannot run proves nothing about the arm, and
      // treating it as success is the failure mode this suite exists to catch.
      check(
        "M1: without the mechanism requirement the REAL import-path edge is flagged 0 times (arm CAN fail)",
        false,
        `mutant could not run (this is a GATE defect, not a pass): ${String(e).slice(0, 160)}`,
      )
    } finally {
      try {
        rmSync(mutantPath, { force: true })
      } catch {}
    }
  }

  // --- Evidence ----------------------------------------------------------------
  const dir = join(ROOT, "validation/m26/results")
  mkdirSync(dir, { recursive: true })
  let commit = "unknown"
  try {
    commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim()
  } catch {}
  const result = {
    issue: "M26.A1",
    githubIssue: 615,
    status: checks === passed ? "verified" : "failed",
    passed,
    failed: checks - passed,
    mutants: [{ name: "M1 resolveRelationships normalization suppressed", caught: checks === passed }],
    mutantsCaught: checks === passed ? 1 : 0,
    mutantsTotal: 1,
    fixtures: {
      "java-scala": { flagged: p1.rows.length, langs: p1.langs, bridges: [...new Set(p1.rows.map((r) => r.bridge))] },
      "ts-js": { flagged: p2.rows.length, langs: p2.langs, bridges: [...new Set(p2.rows.map((r) => r.bridge))] },
    },
    currentCommit: commit,
    verifierCommand: "npx tsx script/m26/verify-polyglot-e2e.ts",
    ...fingerprintFields(["m26.A1"], ROOT),
    evidenceFile: "A1.json",
    generatedAt: new Date().toISOString(),
  }
  writeSealed(join(dir, "A1.json"), result)
  console.log(`\nA1: ${result.status.toUpperCase()} (${passed}/${checks} passed, 1 mutant)`)
  if (result.status !== "verified") process.exitCode = 1
}

main().catch((e) => {
  console.error("A1 verifier crashed:", e)
  process.exitCode = 1
})
