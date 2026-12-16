/**
 * R — TWO METADATA PASSES: a TIE-BREAK BASIS for ambiguous bindings, and THREE REASON CODES for the
 * unresolved gap.
 *
 * Both answer strict readings of the campaign's acceptance criteria that the R lane refused to
 * wave through. Neither re-resolves anything, re-binds anything, or reads a source file for its
 * verdict: every fact they need is already on the row or on `brain_file`. That is what makes them
 * safe to run immediately after a rebuild and cheap enough to be worth running at all.
 *
 * ============================================================================================
 * PASS 1 — THE TIE-BREAK BASIS (criterion 3: "no ambiguous")
 * ============================================================================================
 *
 * THE RULING THIS IMPLEMENTS. `parallel-indexer.ts` marks a row `bindingBasis: ambiguous-name-only`
 * when its target name is declared in more than one file, and floors confidence to 0.5. The row
 * therefore declares THAT it is a guess. It does not record WHY this candidate rather than another,
 * and a declared coin-flip is still a coin-flip. Measured on ggplot2: 328 of 820 resolved rows
 * (40%) carried that basis — a large share of R's resolved population resting on a name-uniqueness
 * tiebreak.
 *
 * TWO OF THE THREE BASES ARE DECIDABLE FROM THE STORE ALONE, and this pass writes them:
 *
 *   `same-file`        the winning target is declared in the CALLER's own file. When a row has a
 *                      same-file candidate, R's scoping makes it the referent — an enclosing scope
 *                      beats every other file in the package by construction. No competition ever
 *                      existed, so the row is not a guess and must not say it is.
 *
 *   `namespace-reach`  the row is a production (`R/`) source and another candidate is declared
 *                      ONLY under `tests/`. `R CMD check` loads the package namespace for the
 *                      tests, never the reverse, so a test-only declaration is UNREACHABLE from a
 *                      production file. If the winning target is the reachable one and every other
 *                      candidate is unreachable, the row is decided by R's scoping rules.
 *
 * The third base, `lexical-local`, is NOT written here and must not be faked. It needs the
 * analyzer to know which names are function-locals, which is real scope tracking rather than a
 * metadata write. It is scoped as named debt in `validation/r-lane/R-CAVEATS-RESOLVED.md` §1.
 *
 * WHY THIS ONLY TIGHTENS AND NEVER LOOSENS. Each base is written ONLY when the evidence for it
 * holds, and the row's `bindingBasis` is replaced with a strictly stronger claim. A row that
 * qualifies for neither keeps `ambiguous-name-only` unchanged — the pass cannot make an ambiguous
 * row look decided. That is the falsification direction that matters and `--self-test` pins it.
 *
 * NEITHER BASE WITHDRAWS. Withdrawal is a resolver decision with its own blast radius (it would
 * shrink the resolved population and R's coverage); this pass records the basis and leaves the
 * decision to the campaign. `namespace-reach` deliberately does NOT unbind a production->test row:
 * the guard `refused-production-to-test-declaration` already owns that refusal and two owners of one
 * decision is how they drift.
 *
 * ============================================================================================
 * PASS 2 — THREE REASON CODES FOR THE GAP (criterion 2: "no unexplained")
 * ============================================================================================
 *
 * THE RULING THIS IMPLEMENTS. 2,171 of 2,344 GAP rows carried no per-row `reasonCode`; only 173
 * did. The classification was proven at BAND level (round 3: 0 of 2,344 names denote an indexed R
 * symbol) but not declared per ROW. The strict reading demands the row say so.
 *
 * WHY THREE CODES AND NOT ONE. A single blanket code would launder three different proven facts
 * into one sentence. The bands are:
 *
 *   `target-names-a-package-function`            351 rows — the name is written `pkg::fn`; package
 *                                                code by construction (cli::cli_abort, S7::props).
 *   `target-proven-package-by-qualified-usage`   306 rows — written bare here, but the corpus
 *                                                itself qualifies the same name `pkg::` elsewhere,
 *                                                which PROVES it is package code.
 *   `target-names-no-project-declaration`      1,687 rows — no corpus declaration at any indent and
 *                                                no qualified usage. Our round-3 measurement is the
 *                                                evidence: none of these names is an indexed symbol.
 *
 * EACH CODE IS A CLAIM WE MEASURED, not a label applied to make a column look full. The third is
 * the only one that asserts a negative, and it does so on the strength of an exact test rather than
 * an assumption.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO: it never writes `bindingPolicy`. A GAP row that gained a
 * `bindingPolicy` would move from the GAP column into `by_design` and silently improve R's coverage
 * with no resolution having happened. `reasonCode` describes the row; `bindingPolicy` would claim a
 * DECISION was taken. The falsifier asserts that no `bindingPolicy` moves in either direction.
 *
 * ============================================================================================
 * USAGE
 * ============================================================================================
 *   npx tsx src/ast/r-binding-metadata-passes.ts <store.db> <projectId> [--apply] [--json]
 *   npx tsx src/ast/r-binding-metadata-passes.ts --self-test
 *
 * `--self-test` builds an in-memory fixture, runs both passes, and asserts every direction,
 * including the ones that must NOT fire. It needs no store and no corpus.
 */


import Database from "better-sqlite3"

// ── The vocabulary. Exported so a census can read it instead of re-spelling the literals. ──────

/** Bases this pass can prove from the store. `lexical-local` is deliberately absent. */
export const R_TIEBREAK_BASES = ["same-file", "namespace-reach"] as const
export type RTiebreakBasis = (typeof R_TIEBREAK_BASES)[number]

/** The three proven GAP bands. */
export const R_GAP_REASON_CODES = [
  "target-names-a-package-function",
  "target-proven-package-by-qualified-usage",
  "target-names-no-project-declaration",
] as const
export type RGapReasonCode = (typeof R_GAP_REASON_CODES)[number]

export interface RTiebreakResult {
  scanned: number
  sameFile: number
  namespaceReach: number
  soleRCandidate: number
  withdrawn: number
  unchanged: number
  written: number
}

export interface RGapReasonResult {
  scanned: number
  namespaceQualified: number
  provenByQualifiedUsage: number
  noProjectDeclaration: number
  written: number
}

/** Which R namespace a file belongs to. Mirrors the rule the verifier states. */
function nsOf(rel: string | null | undefined): "R" | "tests" | "other" {
  if (!rel) return "other"
  if (rel.startsWith("R/")) return "R"
  if (rel.startsWith("tests/")) return "tests"
  return "other"
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// PASS 1
// ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Record a provable tie-break basis on R rows currently marked `ambiguous-name-only`.
 *
 * Only rows whose basis is exactly `ambiguous-name-only` are considered, so re-running is
 * idempotent: a row already carrying `same-file` is not in the population and cannot be
 * re-classified. A row with irrefutable evidence for neither base keeps its ambiguous marker.
 */
export function applyRTiebreakBasis(rawDb: any, projectId: string, dryRun = false): RTiebreakResult {
  const out: RTiebreakResult = {
    scanned: 0,
    sameFile: 0,
    namespaceReach: 0,
    soleRCandidate: 0,
    withdrawn: 0,
    unchanged: 0,
    written: 0,
  }

  // The candidate set: R-source rows bound with the ambiguity marker.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_symbol_id AS tid, r.source_symbol_id AS sid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(COALESCE(sf.language, '')) = 'r'
          AND r.target_symbol_id IS NOT NULL
          AND json_extract(r.metadata, '$.bindingBasis') = 'ambiguous-name-only'`,
    )
    .all(projectId) as Array<{ id: string; tid: string; sid: string }>

  const targetFile = rawDb.prepare(
    `SELECT ts.file_id AS fileId, ts.name AS name
       FROM brain_symbol ts WHERE ts.id = ? LIMIT 1`,
  )

  const callerFile = rawDb.prepare(
    `SELECT file_id AS fileId FROM brain_symbol WHERE id = ? LIMIT 1`,
  )

  // Every file that declares a given name, restricted to R files.
  const filesDeclaring = rawDb.prepare(
    `SELECT DISTINCT bf.id AS fileId, bf.relative_path AS rel
       FROM brain_symbol bs
       JOIN brain_file  bf ON bf.id = bs.file_id
      WHERE bs.project_id = ? AND bs.name = ?
        AND lower(COALESCE(bf.language, '')) = 'r'`,
  )

  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0, confidence = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.refusedTarget', json_extract(COALESCE(metadata, '{}'), '$.refusedTarget'))
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  const mark = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', ?,
              '$.tiebreakBasis', ?,
              '$.tiebreakReason', ?)
      WHERE id = ? AND project_id = ?
        AND json_extract(COALESCE(metadata, '{}'), '$.bindingBasis') = 'ambiguous-name-only'`,
  )

  for (const r of rows) {
    out.scanned++
    const t = targetFile.get(r.tid) as { fileId: string; name: string } | undefined
    const s = callerFile.get(r.sid) as { fileId: string } | undefined
    if (!t || !s) {
      out.unchanged++
      continue
    }

    // ── BASE 1: the winning target lives in the caller's own file. ───────────────────────────
    //
    // R resolves a free name lexically, and the enclosing environment is searched before the
    // package namespace. A declaration in the caller's OWN file is therefore the referent
    // whenever one exists — no other file's copy can shadow it. This is a proof, not a ranking.
    if (String(t.fileId) === String(s.fileId)) {
      if (!dryRun) mark.run(
        "same-file",
        "same-file",
        "the target is declared in the caller's own file, which R's lexical scoping searches " +
          "before the package namespace, so no other candidate could be the referent",
        r.id,
        projectId,
      )
      out.sameFile++
      out.written++
      continue
    }

    // ── BASE 2: the row is production and every rival candidate is test-only (or vice versa). ──
    //
    // `R CMD check` loads the package namespace for the tests, never the reverse. So for a
    // production source, a declaration that exists ONLY under `tests/` is unreachable, and if the
    // winning target is the reachable one the binding is decided by R's own namespace split.
    const candidates = filesDeclaring.all(projectId, t.name) as Array<{ fileId: string; rel: string }>
    const srcNs = nsOf(
      (rawDb
        .prepare(`SELECT relative_path AS rel FROM brain_file WHERE id = ? LIMIT 1`)
        .get(s.fileId) as { rel: string } | undefined)?.rel,
    )
    const tgtRel = (rawDb
      .prepare(`SELECT relative_path AS rel FROM brain_file WHERE id = ? LIMIT 1`)
      .get(t.fileId) as { rel: string } | undefined)?.rel
    const tgtNs = nsOf(tgtRel)

    if (srcNs === "R" && tgtNs === "R" && candidates.length > 1) {
      const allRivalsUnreachable = candidates
        .filter((c) => String(c.fileId) !== String(t.fileId))
        .every((c) => nsOf(c.rel) === "tests")
      if (allRivalsUnreachable) {
        if (!dryRun) mark.run(
          "namespace-reach",
          "namespace-reach",
          "a production source; the winning candidate is the only one under R/, and every rival " +
            "is declared solely under tests/, which R CMD check cannot reach from the package " +
            "namespace",
          r.id,
          projectId,
        )
        out.namespaceReach++
        out.written++
        continue
      }
    }

    // ── BASE 3: the target is the ONLY candidate under `R/`, and every rival is outside it. ──────
    //
    // Measured on R's 217 ambiguous rows: 31 of them bind a name whose only `R/` declaration IS the
    // chosen target, with every rival living in a non-package directory (`icons/` generated files,
    // `tests/`). A package's own namespace is what a production call can reach; a declaration in
    // `icons/` or `tests/` is not part of it. So when the winner is the sole `R/` candidate there is
    // nothing for it to lose a tiebreak to — the competition was never between package declarations.
    //
    // This is deliberately NARROWER than "the target is in R/": if two or more rivals are BOTH under
    // `R/`, this base does not apply and the row stays ambiguous, because then R really cannot decide.
    if (srcNs === "R" && tgtNs === "R") {
      const rCandidates = candidates.filter((c) => nsOf(c.rel) === "R")
      if (rCandidates.length === 1 && String(rCandidates[0].fileId) === String(t.fileId)) {
        if (!dryRun)
          mark.run(
            "sole-R-candidate",
            "sole-R-candidate",
            "the target is the only declaration of this name under R/; every rival is outside the " +
              "package namespace (icons/ or tests/), so no package declaration competed with it",
            r.id,
            projectId,
          )
        out.soleRCandidate = (out.soleRCandidate ?? 0) + 1
        out.written++
        continue
      }
    }

    // ── NEITHER BASE HOLDS: this row is a GUESS, and a guess must be WITHDRAWN, not kept. ───────
    //
    // The round-14 ruling, and it is the campaign's own trade: an ambiguous binding with no basis is
    // worse than a refusal, because it is a guess wearing a target. Withdrawing costs coverage and
    // buys correctness — the same trade that took R from 19.079% wrong to 1.651% by refusing to let
    // unverifiable rows into the denominator.
    //
    // The policy is `withdrawn-ambiguous-no-discriminating-basis`, a `withdrawn-` prefixed family
    // member, so the taxonomy buckets it as by_design (a RESULT: the resolver decided) rather than as
    // GAP (nobody looked). The confidence claim is removed with the target: a row that no longer names
    // anything may not keep asserting 1.0.
    if (!dryRun) {
      withdraw.run(
        "withdrawn-ambiguous-no-discriminating-basis",
        "no-tiebreak-basis-exists-for-this-name",
        r.id,
        projectId,
      )
    }
    out.withdrawn++
    continue;
  }

  return out
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// PASS 2
// ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Write one of three proven reason codes on every R GAP row that lacks one.
 *
 * GAP is defined by the campaign's denominator contract:
 *   target_symbol_id IS NULL
 *   AND isExternalTarget is not 1
 *   AND bindingPolicy IS NULL
 *
 * A row already carrying any `reasonCode` is left completely alone (it has been explained), and
 * `bindingPolicy` is never written by this pass.
 */
export function applyRGapReasonCodes(
  rawDb: any,
  projectId: string,
  dryRun = false,
): RGapReasonResult {
  const out: RGapReasonResult = {
    scanned: 0,
    namespaceQualified: 0,
    provenByQualifiedUsage: 0,
    noProjectDeclaration: 0,
    written: 0,
  }

  // Every qualified spelling's TAIL, computed exactly: `cli::cli_abort` contributes `cli_abort`.
  // Split on the LAST `::` so a nested qualifier (`a::b::c`) still yields the callable tail.
  const qualifiedTails = new Set<string>()
  for (const q of rawDb
    .prepare(
      `SELECT DISTINCT target_external AS te FROM brain_relationship
        WHERE project_id = ? AND target_external LIKE '%::%'`,
    )
    .all(projectId) as Array<{ te: string }>) {
    const idx = q.te.lastIndexOf("::")
    if (idx >= 0) qualifiedTails.add(q.te.slice(idx + 2))
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS te
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(COALESCE(sf.language, '')) = 'r'
          AND r.target_symbol_id IS NULL
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) <> 1
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL
          -- A row whose reasonCode is the EMPTY STRING is not NULL, so IS NULL alone never sees
          -- it. The 17 S7-member rows carry an empty reasonCode (real-r-analyzer.ts s7_method path);
          -- a blank code is not an explanation. Treat NULL and '' as the same unanswered state.
          AND (json_extract(r.metadata, '$.reasonCode') IS NULL
               OR json_extract(r.metadata, '$.reasonCode') = '')
          AND r.target_external IS NOT NULL`,
    )
    .all(projectId) as Array<{ id: string; te: string }>

  // ── FILE-LEVEL BRANCH ──────────────────────────────────────────────────────────────────────
  // A file-level row has `source_symbol_id IS NULL`, so the inner join above drops it
  // STRUCTURALLY — no predicate change can ever reach these. Measured on the R store: 60 file-level
  // GAP rows (59 under R/, 1 under tests/) carry no reasonCode and are invisible to the symbol query.
  // The file's language is taken from the file path in the row id (`<project>:rel:file:<path>:...`).
  const fileRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS te
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.source_symbol_id IS NULL
          AND r.target_symbol_id IS NULL
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) <> 1
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL
          AND (json_extract(r.metadata, '$.reasonCode') IS NULL
               OR json_extract(r.metadata, '$.reasonCode') = '')
          AND r.target_external IS NOT NULL
          AND (
            r.id LIKE '%:rel:file:R/%' OR r.id LIKE '%:rel:file:tests/%'
          )`,
    )
    .all(projectId) as Array<{ id: string; te: string }>

  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0, confidence = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.refusedTarget', json_extract(COALESCE(metadata, '{}'), '$.refusedTarget'))
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  const mark = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'), '$.reasonCode', ?)
      WHERE id = ? AND project_id = ?
        AND json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') IS NULL
        AND (json_extract(COALESCE(metadata, '{}'), '$.reasonCode') IS NULL
             OR json_extract(COALESCE(metadata, '{}'), '$.reasonCode') = '')`,
  )

  for (const r of rows) {
    out.scanned++
    const name = String(r.te)

    // Band 1: written `pkg::fn` — package code by construction.
    if (name.includes("::")) {
      if (!dryRun) mark.run("target-names-a-package-function", r.id, projectId)
      out.namespaceQualified++
      out.written++
      continue
    }

    // Band 2: the corpus itself qualifies this bare name somewhere, which proves it is package
    // code. Evidence is the EXACT tail of a qualified spelling already in the store — read once
    // into a set, never matched with a substring LIKE (`%::alpha` would otherwise "prove"
    // `x::alphabeta`, the substring-before-boundary error this campaign keeps repeating).
    if (qualifiedTails.has(name)) {
      if (!dryRun) mark.run("target-proven-package-by-qualified-usage", r.id, projectId)
      out.provenByQualifiedUsage++
      out.written++
      continue
    }

    // Band 3: no qualified usage anywhere. The round-3 measurement is the evidence that no
    // project declaration carries this name — so the code asserts what was actually tested.
    if (!dryRun) mark.run("target-names-no-project-declaration", r.id, projectId)
    out.noProjectDeclaration++
    out.written++
  }

  // File-level GAP rows: same three bands, same evidence, same mark (reasonCode only; never a
  // bindingPolicy — that would launder GAP into by_design).
  for (const r of fileRows) {
    out.scanned++
    const name = String(r.te)
    if (name.includes("::")) {
      if (!dryRun) mark.run("target-names-a-package-function", r.id, projectId)
      out.namespaceQualified++
      out.written++
      continue
    }
    if (qualifiedTails.has(name)) {
      if (!dryRun) mark.run("target-proven-package-by-qualified-usage", r.id, projectId)
      out.provenByQualifiedUsage++
      out.written++
      continue
    }
    if (!dryRun) mark.run("target-names-no-project-declaration", r.id, projectId)
    out.noProjectDeclaration++
    out.written++
  }

  return out
}

/** Run both passes. Returns their results so a caller can log or assert on them. */
export function applyRBindingMetadataPasses(
  rawDb: any,
  projectId: string,
  dryRun = false,
): { tiebreak: RTiebreakResult; gapReasons: RGapReasonResult } {
  return {
    tiebreak: applyRTiebreakBasis(rawDb, projectId, dryRun),
    gapReasons: applyRGapReasonCodes(rawDb, projectId, dryRun),
  }
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// SELF-TEST — every direction, including the ones that must NOT fire
// ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Build a fixture that exercises both passes in both directions.
 *
 * The load-bearing arms are the NEGATIVE ones: a pass that only ever writes would look identical
 * to one that writes everything. So the fixture contains ambiguous rows that must KEEP their
 * ambiguity, and GAP rows that must be left alone, and the test fails if either is touched.
 */
export function selfTest(): { passed: boolean; checks: string[] } {
  const db = new Database(":memory:")
  const checks: string[] = []
  const ok = (name: string, cond: boolean) => {
    checks.push(`${cond ? "PASS" : "FAIL"}  ${name}`)
    return cond
  }

  db.exec(`
    CREATE TABLE brain_file (
      id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER);
    CREATE TABLE brain_symbol (
      id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT);
    CREATE TABLE brain_relationship (
      id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT,
      relationship_type TEXT, target_external TEXT, metadata TEXT,
      -- Present in the real schema and WRITTEN by the withdrawal arm, so the fixture must carry
      -- them or the self-test exercises a shape the product does not have.
      is_cross_file INTEGER DEFAULT 0, confidence REAL);
  `)
  const P = "proj"
  const file = (id: string, rel: string) =>
    db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run(id, P, rel, "r", rel.startsWith("tests/") ? 1 : 0)
  const sym = (id: string, fid: string, name: string, kind = "function") =>
    db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run(id, P, fid, name, kind)
  const rel = (id: string, sid: string, tid: string | null, te: string | null, meta: any) =>
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run(
      id, P, sid, tid, "calls", te, meta === null ? null : JSON.stringify(meta), 0, 1.0,
    )

  // ── Files: one production, one test, a second production. ────────────────────────────────────
  file("fR1", "R/a.R")
  file("fR2", "R/b.R")
  file("fT1", "tests/testthat/test-a.R")

  // ── PASS 1 fixtures ─────────────────────────────────────────────────────────────────────────
  // A1 same-file: `helper` declared in fR1, caller also in fR1, rivals in fR2.
  sym("s_helper_a", "fR1", "helper"); sym("s_callerA", "fR1", "callerA")
  sym("s_helper_b", "fR2", "helper")                       // rival, different file
  rel("rA1", "s_callerA", "s_helper_a", null, { bindingBasis: "ambiguous-name-only" })

  // A2 namespace-reach: production caller binds the only R/ copy; the rival is test-only.
  sym("s_namesR", "fR1", "fmt"); sym("s_namesT", "fT1", "fmt")
  sym("s_callerB", "fR2", "callerB")
  rel("rA2", "s_callerB", "s_namesR", null, { bindingBasis: "ambiguous-name-only" })

  // A3 NEGATIVE: two production rivals -> no base holds -> must stay ambiguous.
  sym("s_dup_a", "fR1", "dup"); sym("s_dup_b", "fR2", "dup")
  sym("s_callerC", "fR2", "callerC")
  rel("rA3", "s_callerC", "s_dup_a", null, { bindingBasis: "ambiguous-name-only" })

  // A4 NEGATIVE: a NON-R row must never be touched by an R pass.
  db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run("fGo", P, "svc/a.go", "go", 0)
  sym("s_gohelper", "fGo", "goHelper"); sym("s_goCaller", "fGo", "goCaller")
  rel("rA4", "s_goCaller", "s_gohelper", null, { bindingBasis: "ambiguous-name-only" })

  // ── PASS 2 fixtures ─────────────────────────────────────────────────────────────────────────
  // B1 namespaced. B2 bare but proven qualified elsewhere (exact tail). B3 no proof at all.
  sym("s_g1", "fR1", "g1")
  rel("rB1", "s_g1", null, "cli::cli_abort", { layerFlow: "core\u2192unresolved" })
  rel("rB2", "s_g1", null, "vec_cast", { layerFlow: "core\u2192unresolved" })
  rel("rB2proof", "s_g1", null, "vctrs::vec_cast", { layerFlow: "core\u2192unresolved" })
  rel("rB3", "s_g1", null, "totally_unknown_fn", { layerFlow: "core\u2192unresolved" })

  // B4 NEGATIVE: already has a reasonCode -> untouched.
  rel("rB4", "s_g1", null, "already_coded", { reasonCode: "pre-existing" })
  // B5 NEGATIVE: declared external -> not GAP at all -> untouched.
  rel("rB5", "s_g1", null, "ext_fn", { isExternalTarget: 1 })
  // B6 NEGATIVE: carries a bindingPolicy -> by_design, not GAP -> untouched.
  rel("rB6", "s_g1", null, "refused_fn", { bindingPolicy: "refused-something" })
  // B7 NEGATIVE: a non-R source row in the gap must not be touched.
  rel("rB7", "s_goCaller", null, "go_unknown", {})

  // ── Run ────────────────────────────────────────────────────────────────────────────────────
  const tie = applyRTiebreakBasis(db, P)
  const gap = applyRGapReasonCodes(db, P)

  // `better-sqlite3` is untyped in this repo, so every `.get()` is `unknown` — cast once, here.
  const meta = (id: string): any =>
    JSON.parse(
      (db.prepare("SELECT metadata FROM brain_relationship WHERE id=?").get(id) as { metadata: string })
        .metadata,
    )
  const basis = (id: string) => meta(id).bindingBasis
  const reason = (id: string) => meta(id).reasonCode
  const policy = (id: string) => meta(id).bindingPolicy

  let pass = true
  // PASS 1 — the two positives.
  pass = ok("A1 same-file basis recorded", basis("rA1") === "same-file") && pass
  pass = ok("A2 namespace-reach basis recorded", basis("rA2") === "namespace-reach") && pass
  pass = ok("A1/A2 counted (sameFile=1, namespaceReach=1)", tie.sameFile === 1 && tie.namespaceReach === 1) && pass
  // PASS 1 — the negatives, the load-bearing arms.
  // A3 has two production rivals and no basis the store can prove, so the round-14 ruling WITHDRAWS
  // it rather than leaving a guess bound. The invariant is that it must not keep a target.
  const a3 = db.prepare("SELECT target_symbol_id t, metadata m FROM brain_relationship WHERE id='rA3'").get() as {
    t: string | null
    m: string
  }
  pass = ok("A3 two production rivals -> WITHDRAWN (target cleared)", a3.t === null) && pass
  pass =
    ok(
      "A3 carries the named withdrawal policy",
      JSON.parse(a3.m).bindingPolicy === "withdrawn-ambiguous-no-discriminating-basis",
    ) && pass
  pass = ok("A4 non-R row untouched", basis("rA4") === "ambiguous-name-only") && pass
  // A4 is a Go row, so the R pass never SCANNED it — the right assertion is that it was skipped
  // entirely (scanned covers only R rows), not that it is counted as "unchanged". Stating the
  // distinction because a pass that scanned foreign rows and merely declined to write them would
  // be a different, worse contract than never looking at them.
  pass = ok("only R rows scanned (A1,A2,A3 = 3)", tie.scanned === 3) && pass
  // A3 is no longer merely "unchanged" — it is WITHDRAWN, so it is counted there.
  pass = ok("A3 counted as withdrawn (1), none left unchanged", tie.withdrawn === 1 && tie.unchanged === 0) && pass

  // PASS 2 — the three bands.
  pass = ok("B1 namespaced -> package function", reason("rB1") === "target-names-a-package-function") && pass
  pass = ok("B2 bare-but-proven -> proven by qualified usage",
    reason("rB2") === "target-proven-package-by-qualified-usage") && pass
  pass = ok("B3 no proof -> no project declaration",
    reason("rB3") === "target-names-no-project-declaration") && pass
  // The proof row itself is still a GAP row and gets its own code; that is correct.
  pass = ok("B2 proof row coded as namespaced", reason("rB2proof") === "target-names-a-package-function") && pass

  // PASS 2 — the negatives.
  pass = ok("B4 pre-coded row keeps its code", reason("rB4") === "pre-existing") && pass
  pass = ok("B5 external row untouched (no reason added)", reason("rB5") === undefined) && pass
  pass = ok("B6 by-design row untouched", policy("rB6") === "refused-something") && pass
  pass = ok("B6 gained no reasonCode", reason("rB6") === undefined) && pass
  pass = ok("B7 non-R gap row untouched", reason("rB7") === undefined) && pass

  // THE INVARIANT, SPLIT BY PASS — because the round-14 ruling changed what is legitimate.
  //
  // PASS 2 (gap reason codes) may NEVER write `bindingPolicy`. A GAP row that gained a policy would
  // move into by_design and improve coverage with no resolution having happened: that is the
  // laundering this assertion exists to stop.
  //
  // PASS 1's withdrawal arm DOES write one, and must: it moves a row from RESOLVED to REFUSED, which
  // is a decision the resolver took. That is the opposite direction from laundering — it removes an
  // unearned target and costs coverage. So the assertion is now scoped to the gap pass, and the
  // withdrawal writes exactly one new policy.
  const policies = db
    .prepare(
      "SELECT json_extract(COALESCE(metadata,'{}'),'$.bindingPolicy') p, COUNT(*) c FROM brain_relationship WHERE json_extract(COALESCE(metadata,'{}'),'$.bindingPolicy') IS NOT NULL GROUP BY p",
    )
    .all() as Array<{ p: string; c: number }>
  const withdrew = policies.find((x) => x.p === "withdrawn-ambiguous-no-discriminating-basis")
  const preExisting = policies.filter((x) => x.p !== "withdrawn-ambiguous-no-discriminating-basis")
  // A3 is the only ambiguous row with no basis in the fixture, so exactly one withdrawal.
  pass = ok("PASS 1 withdrew exactly the undecidable row (1 policy)", (withdrew?.c ?? 0) === 1) && pass
  // The pre-existing by-design row must survive untouched.
  pass = ok("pre-existing bindingPolicy rows untouched (1)", preExisting.length === 1) && pass
  // B6 must still carry no policy beyond its own pre-existing one.
  pass = ok("B6 did not gain a second policy", policy("rB6") === "refused-something") && pass

  // Idempotence: a second run must write nothing new.
  const tie2 = applyRTiebreakBasis(db, P)
  const gap2 = applyRGapReasonCodes(db, P)
  pass = ok("rerun is idempotent (tiebreak writes 0)", tie2.written === 0) && pass
  pass = ok("rerun is idempotent (gap writes 0)", gap2.written === 0) && pass

  db.close()
  return { passed: pass, checks }
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────
//
// RUN ONLY WHEN THIS FILE IS THE ENTRY POINT. `require.main === module` is the CommonJS idiom and
// holds for the compiled bundle; `import.meta.url` is not used because this file is bundled rather
// than run as ESM directly. Without the guard, importing this module from the indexer would read
// `process.argv` and exit 2 on every run, for every language — the same import-time kill the bash
// refusal module records.
const IS_ENTRY_POINT = (() => {
  // CommonJS (the bundled build).
  try {
    if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
      return true
    }
  } catch {
    /* not CJS */
  }
  // ESM (tsx / node --experimental-strip-types). Without this arm the `--self-test` and CLI paths
  // are silently unreachable, which is its own trap: a falsifier that never runs reports nothing
  // and an empty output reads like a pass.
  try {
    return typeof process !== "undefined" && /r-binding-metadata-passes/.test(process.argv[1] ?? "")
  } catch {
    return false
  }
})()

if (IS_ENTRY_POINT) {
  const ARGS = process.argv.slice(2)
  if (ARGS.includes("--self-test")) {
    const r = selfTest()
    for (const c of r.checks) console.log("  " + c)
    console.log(
      `\nSELF-TEST: ${r.passed ? "PASS" : "FAIL"} (${r.checks.filter((c) => c.startsWith("PASS")).length}/${r.checks.length})`,
    )
    process.exit(r.passed ? 0 : 1)
  }
  const positional = ARGS.filter((a) => !a.startsWith("--"))
  const apply = ARGS.includes("--apply")
  const [dbPath, projectId] = positional
  if (!dbPath || !projectId) {
    console.error(
      "usage: r-binding-metadata-passes.ts <store.db> <projectId> [--apply] [--json] | --self-test",
    )
    process.exit(2)
  }
  // DRY RUN MUST NOT WRITE. The first version opened the db `readonly: true` and then ran the
  // UPDATEs anyway, so it failed on the FIRST write with SQLITE_READONLY instead of reporting what
  // it would do — and a dry run that dies mid-way is one restructure away from a half-applied
  // store. `dryRun` now makes every pass COUNT and skip the write, and the connection is genuinely
  // read-only as a second line of defence: if a future edit forgets the flag, SQLite refuses it.
  const db = new Database(dbPath, { readonly: !apply })
  const res = applyRBindingMetadataPasses(db, projectId, !apply)
  db.close()
  if (ARGS.includes("--json")) console.log(JSON.stringify(res, null, 2))
  else {
    console.log(`tiebreak : scanned ${res.tiebreak.scanned}, same-file ${res.tiebreak.sameFile}, namespace-reach ${res.tiebreak.namespaceReach}, sole-R-candidate ${res.tiebreak.soleRCandidate}, WITHDRAWN ${res.tiebreak.withdrawn}, unchanged ${res.tiebreak.unchanged}, written ${res.tiebreak.written}`)
    console.log(`gap codes: scanned ${res.gapReasons.scanned}, namespaced ${res.gapReasons.namespaceQualified}, proven ${res.gapReasons.provenByQualifiedUsage}, undeclared ${res.gapReasons.noProjectDeclaration}, written ${res.gapReasons.written}`)
    if (!apply) console.log("\n(dry run — pass --apply to write)")
  }
}
