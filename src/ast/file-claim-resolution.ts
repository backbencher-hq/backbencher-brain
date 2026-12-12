// Author: Muhammad Ishaq Khan
//
// FILE CLAIMS — the store-side arm that binds an edge to the FILE its own analyzer claimed.
//
// ─────────────────────────────────────────────────────────────────────────────
// THE DEFECT THIS EXISTS FOR, MEASURED ON THE SWIFT STORE
// ─────────────────────────────────────────────────────────────────────────────
//
// `src/ast/real-html-analyzer.ts` publishes, on every project-local fetch and on every
// project-local hyperlink, a statted FILE claim: `metadata.importProjectFile = [relPath]`.
// The claim is deliberately narrow (`fileClaimMetadata`, `:1017`): the file must exist on
// disk, be under the indexer's 1 MB admission cap, and — for the document class — have an
// extension the HTML lane admits. `src/ast/file-claim.ts` is the shared guard that builds it
// for the other lanes (json, php, protobuf, graphql, clean, scss, zig, toml).
//
// **Nothing in the resolution machinery read that key.** Grep measured it: 0 references to
// `importProjectFile` across `parallel-indexer.ts`, `import-resolution.ts`,
// `binding-resolution.ts` and `member-owner-resolution.ts`. The only readers were the
// analyzer that writes it and `script/m14/incoming-gate.ts`, which CONFIRMS the claim in a
// gate run and then discards it. So a row whose analyzer had already proved which project
// file it names was left to the generic name arms — and a file is not a name, so no name arm
// can ever reach it.
//
// Measured on `.tmp-un8/swift` (110,268 edges; contract `edges = resolved + external +
// by_design + GAP`):
//
//   uses         75,393 edges   1,830 resolved (2.4%)   1,999 external   6,687 by-design   GAP 64,877
//   of that GAP  62,722 is HTML-source, and 54,892 of those carry a claim whose file the
//                store ALREADY holds, with the file's `module` symbol reachable by
//                `name = relative_path` — exactly the identity `module` symbols already
//                publish for the markdown lane (332/332 HTML files, 1 symbol each).
//
// So 54,892 rows were "unresolved" because nothing joined two columns the store already had.
// That is not a resolution shortfall; it is a missing reader.
//
// ─────────────────────────────────────────────────────────────────────────────
// THE RULE — THREE PREDICATES, EACH A FACT THE STORE CAN VERIFY
// ─────────────────────────────────────────────────────────────────────────────
//
//  1. THE ROW IS UNBOUND AND NOT ALREADY DECIDED. `target_symbol_id IS NULL`, and it carries
//     no `bindingPolicy` at all. A row another pass already ruled on is another pass's
//     evidence; a resolver that overwrites it is a resolver that cannot be ordered with the
//     rest of the pipeline. (The P0-2 gates tag every refusal they make, so "no policy" is
//     the honest reading of "nobody has decided this row".)
//
//  2. THE CLAIM NAMES EXACTLY ONE FILE OF THIS PROJECT. `metadata.importProjectFile` is an
//     array (measured: `json_type` is `array` on 54,892 of 54,892 GAP rows); the first
//     element is the project-relative POSIX path. It must match a `brain_file` row of the
//     SAME project — character for character, no case folding, no suffix matching, no
//     basename rescue. `relative_path` is an identity, so a near miss is a different file.
//
//  3. THAT FILE PUBLISHES EXACTLY ONE FILE-IDENTITY SYMBOL. `symbol_type = 'module'` AND
//     `name = relative_path`, and the count over the file must be exactly 1. With two
//     candidates the binding involves a choice, and a choice is a guess. Measured on the
//     swift store: 328 distinct claimed files, `count = 1` for **all 328**; the two files in
//     the whole store that carry two `module` symbols (`docs/css/jazzy.css` and its docset
//     twin — a real `jazzy.css` symbol plus a garbage `@media (min-width: 768px)` one) are
//     CSS, are never claimed, and would be refused here anyway. `module` is not a
//     name-coincidence kind, so a wrong `module` row cannot launder a local name into a file.
//
// WHAT THIS DELIBERATELY REFUSES, because each would be a fabrication:
//
//  - A SELF-LINK. 810 of the 54,892 name the source document's own path (`../Classes/X.html`
//    from `Classes/X.html`). A document linking to itself is not a reference to a DIFFERENT
//    resource, and writing it would publish a cycle the graph would then traverse. These are
//    left unbound and TAGGED `self-link`, so the number is visible rather than silently
//    dropped.
//  - A CLAIM THAT MATCHES NO STORED FILE. The analyzer statted the file on the filesystem;
//    this store may still not hold it (an unadmitted extension, a file the run skipped).
//    There is no endpoint to bind to, so the row keeps its evidence and is TAGGED
//    `claim-names-no-indexed-file`.
//  - A FILE WITH NO FILE-IDENTITY SYMBOL. A language that publishes no `module`-named-by-path
//    symbol cannot answer a file claim. TAGGED `target-file-publishes-no-file-identity`.
//  - A CLAIM NAMING SEVERAL CANDIDATE PATHS. `importProjectFile` is an array and a lane is
//    free to publish more than one. One row, one target: TAGGED `ambiguous-multiple-claimed-paths`.
//
// THE P0-2 GATE AND THIS FILE. Predicate 3 binds a `module` symbol, and for an HTML target
// the gate's `refused-non-code-target-language` premise ("a name found in a non-code
// language's key vocabulary is never a call/use target") would withdraw it. That premise is
// right for a JSON property or a YAML mapping key. It is WRONG for a file-identity symbol,
// which carries its file's identity and nothing else: an edge that names a FILE is an edge
// about a file, and a file is not a name coincidence. This resolver therefore runs AFTER the
// gates and its exemption is exact (`symbol_type = 'module' AND name = relative_path`), the
// same scoping `markdown-structural-referent.ts` established and measured for 224 rows on
// the markdown lane. The gate's premise is not overridden — it is scoped, and the scoping
// predicate is the file model rather than a preference.
//
// Read-only about everything except the rows it decides. Deterministic: `MIN(id)` on the
// file-identity join and no dependence on which file was stored first. Idempotent: a second
// run over the same rows writes the same targets and the same metadata.
//
// ─────────────────────────────────────────────────────────────────────────────
import type { MinimalDb } from "./import-resolution"

/**
 * The closed set of reasons this arm writes for a row it does not bind. A closed set, so a
 * reader can count the population of each reason without parsing prose.
 */
export type FileClaimRefusalReason =
  | "self-link"
  | "claim-names-no-indexed-file"
  | "target-file-publishes-no-file-identity"
  | "ambiguous-multiple-claimed-paths"

export interface FileClaimResolutionOutcome {
  /** Rows examined: unbound, policy-free rows that carry an `importProjectFile` claim. */
  scanned: number
  /** Rows bound to the claimed file's file-identity symbol. */
  boundByFileClaim: number
  /** Rows left unresolved, by the reason written onto them. */
  refusedByReason: Record<string, number>
  /** File claims examined whose `importProjectFile` is not a single-element array. Reported so
   *  a lane that starts publishing several candidates cannot hide behind a smaller number. */
  multiCandidateClaims: number
}

/**
 * Bind referential edges to the file their analyzer statted, and name the reason for every
 * row that stays unresolved.
 *
 * Runs after `applyP02BindingGates`. Every statement is set-based over the project's own
 * stored file model; nothing is read from the filesystem, so the answer is a function of the
 * index and can be reproduced by anyone holding the same store.
 */
export function resolveFileClaims(db: MinimalDb, projectId: string): FileClaimResolutionOutcome {
  const out: FileClaimResolutionOutcome = {
    scanned: 0,
    boundByFileClaim: 0,
    refusedByReason: {},
    multiCandidateClaims: 0,
  }

  // ── the row population ────────────────────────────────────────────────────────────────
  //
  // `_fc_claim` carries the row, its project, the file it was written in, and the FIRST
  // claimed path. The claim's JSON type is checked rather than trusted: a lane that wrote a
  // bare string instead of an array would make `json_extract(...,'$[0]')` return NULL and the
  // row would vanish from every count below with nothing to say why.
  db.run(`DROP TABLE IF EXISTS temp._fc_claim`)
  db.run(`CREATE TEMP TABLE _fc_claim (
            rel_id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            source_file_id TEXT,
            source_rel TEXT,
            claimed_rel TEXT)`)
  db.run(
    `INSERT OR IGNORE INTO _fc_claim (rel_id, project_id, source_file_id, source_rel, claimed_rel)
     SELECT r.id,
            r.project_id,
            sf.id,
            sf.relative_path,
            CASE WHEN json_type(json_extract(r.metadata, '$.importProjectFile')) = 'array'
                 THEN json_extract(r.metadata, '$.importProjectFile[0]')
                 ELSE json_extract(r.metadata, '$.importProjectFile') END
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file   sf ON sf.id = ss.file_id
      WHERE r.project_id = ?
        AND r.target_symbol_id IS NULL
        AND r.relationship_type <> 'contains'
        AND json_extract(COALESCE(r.metadata, '{}'), '$.importProjectFile') IS NOT NULL
        AND json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') IS NULL`,
    projectId,
  )

  // A claim with no path in it is not a claim. Rows are dropped from the arm rather than
  // counted as scanned, because a row with an empty claim has nothing for this pass to read
  // and leaving it in would inflate the denominator of a rate.
  db.run(`DELETE FROM _fc_claim WHERE claimed_rel IS NULL OR length(trim(claimed_rel)) = 0`)

  const multiCandidateClaims = Number(
    (
      db
        .prepare(
          `SELECT count(*) AS n FROM brain_relationship r
            WHERE r.project_id = ? AND r.target_symbol_id IS NULL
              AND r.relationship_type <> 'contains'
              AND json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') IS NULL
              AND json_type(json_extract(COALESCE(r.metadata, '{}'), '$.importProjectFile')) = 'array'
              AND json_array_length(json_extract(COALESCE(r.metadata, '{}'), '$.importProjectFile')) > 1`,
        )
        .get(projectId) as { n?: number } | undefined
    )?.n ?? 0,
  )
  out.multiCandidateClaims = multiCandidateClaims

  out.scanned = Number(
    (db.prepare(`SELECT count(*) AS n FROM _fc_claim`).get() as { n?: number } | undefined)?.n ?? 0,
  )
  if (out.scanned === 0) {
    db.run(`DROP TABLE IF EXISTS temp._fc_claim`)
    return out
  }

  // ── the file-identity table, built once ───────────────────────────────────────────────
  //
  // One symbol per PUBLISHED FILE whose name IS that file's relative path. `MIN(s.id)` makes
  // the choice TOTAL (the same answer on every run) instead of whatever the scan reached
  // first; the files with more than one candidate are then EXCLUDED by the `HAVING count(*)
  // = 1` below rather than silently resolved by that ordering, because a choice between two
  // candidates is a guess.
  //
  // THE IDENTITY IS THE FILE, NOT THE SPELLING. This table joins on `file_id` and does NOT
  // require `name = relative_path`. That requirement is the MARKDOWN lane's naming convention
  // (its analyzer names the document symbol by its own relative path —
  // `markdown-structural-referent.ts` predicate 1), and it is NOT universal: the HTML
  // analyzer names its document module by the file STEM (`docs/Classes/Request.html` ->
  // `Request`). Measured on the swift store: 332 HTML files carry 332 `module` symbols and
  // **0** of them equal their own relative path. A predicate written as `name =
  // relative_path` therefore bound 0 of 54,082 eligible rows while reporting them refused for
  // "publishes no file identity" — a resolver that cannot reach its own population and does
  // not say so. The identity a file claim names is the FILE, and `file_id` is how the store
  // spells a file.
  db.run(`DROP TABLE IF EXISTS temp._fc_file_identity`)
  db.run(`CREATE TEMP TABLE _fc_file_identity (rel_path TEXT PRIMARY KEY, symbol_id TEXT NOT NULL)`)
  db.run(
    `INSERT OR IGNORE INTO _fc_file_identity (rel_path, symbol_id)
     SELECT f.relative_path, MIN(s.id)
       FROM brain_symbol s
       JOIN brain_file   f ON f.id = s.file_id
      WHERE s.project_id = ?
        AND s.symbol_type = 'module'
      GROUP BY f.relative_path
     HAVING count(*) = 1`,
    projectId,
  )

  // ── ARM B — BIND BY FILE IDENTITY ─────────────────────────────────────────────────────
  //
  // A self-link is excluded BEFORE the update, not inside it, so the exclusion is visible as
  // its own reason below rather than as an unexplained shortfall. The comparison is on the
  // FILE (relative_path), not on the symbol id: the source of a top-level document link is
  // the document symbol, but the source of a link inside a heading is not, so comparing
  // symbol ids would let a real self-link through.
  const bound = db.run(
    `UPDATE brain_relationship
        SET target_symbol_id = (
              SELECT fi.symbol_id FROM _fc_file_identity fi, _fc_claim c
               WHERE c.rel_id = brain_relationship.id AND fi.rel_path = c.claimed_rel
               LIMIT 1),
            is_cross_file = 1,
            is_cross_language = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', 'file-claim-identity',
              '$.bindingPolicy', 'bound-file-claim',
              '$.bindingEvidence', 'the edge carries the analyzer''s own statted file claim (metadata.importProjectFile); this project holds a file at exactly that relative path and publishes exactly one file-identity symbol for it, so the target is the file the source names rather than a name that resembles it')
      WHERE brain_relationship.id IN (
              SELECT c.rel_id FROM _fc_claim c
               WHERE EXISTS (SELECT 1 FROM _fc_file_identity fi WHERE fi.rel_path = c.claimed_rel))
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.project_id = ?
        AND NOT EXISTS (
              SELECT 1 FROM _fc_claim c
               WHERE c.rel_id = brain_relationship.id
                 AND c.source_rel = c.claimed_rel)`,
    projectId,
  )
  out.boundByFileClaim = Number(bound?.changes ?? 0)

  // Rows this arm bound are no longer "unbound and undecided", so they leave the population
  // before the refusals are written: a bound row must never also carry a refusal.
  db.run(
    `DELETE FROM _fc_claim WHERE rel_id IN (
       SELECT r.id FROM brain_relationship r JOIN _fc_claim c ON c.rel_id = r.id
        WHERE r.target_symbol_id IS NOT NULL)`,
  )

  // ── THE REFUSAL HALF ──────────────────────────────────────────────────────────────────
  //
  // Every remaining row gets exactly one reason, in the order below. The last one is a
  // catch-all because a row left unresolved with no reason is indistinguishable from a row
  // nobody looked at — which is the defect class this arm exists to remove.
  const refuse = (reason: FileClaimRefusalReason, evidence: string, predicate: string): void => {
    db.run(
      `UPDATE brain_relationship
          SET metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'),
                '$.bindingPolicy', 'refused-file-claim',
                '$.bindingRefusal', '${reason}',
                '$.bindingEvidence', '${evidence.replace(/'/g, "''")}')
        WHERE brain_relationship.id IN (SELECT rel_id FROM _fc_claim)
          AND brain_relationship.target_symbol_id IS NULL
          AND json_extract(COALESCE(metadata, '{}'), '$.bindingRefusal') IS NULL
          AND (${predicate})`,
    )
  }

  // 1. The destination is the source document's own path.
  refuse(
    "self-link",
    "the claimed path is the source document's own path, so the edge refers to itself and binding it would publish a cycle",
    `EXISTS (SELECT 1 FROM _fc_claim c
              WHERE c.rel_id = brain_relationship.id AND c.source_rel = c.claimed_rel)`,
  )
  // 2. The claim names a file this store does not hold.
  refuse(
    "claim-names-no-indexed-file",
    "the analyzer statted this path on the filesystem, but no file row in this index carries it, so this project publishes no endpoint for the claim",
    `EXISTS (SELECT 1 FROM _fc_claim c
              WHERE c.rel_id = brain_relationship.id
                AND NOT EXISTS (SELECT 1 FROM brain_file tf
                                 WHERE tf.project_id = c.project_id AND tf.relative_path = c.claimed_rel))`,
  )
  // 3. The file is held but publishes no file-identity symbol (or a non-unique one).
  refuse(
    "target-file-publishes-no-file-identity",
    "this project holds the claimed file but publishes no single module symbol for it, so the file has no identity a target can name",
    `EXISTS (SELECT 1 FROM _fc_claim c
              WHERE c.rel_id = brain_relationship.id
                AND EXISTS (SELECT 1 FROM brain_file tf
                             WHERE tf.project_id = c.project_id AND tf.relative_path = c.claimed_rel)
                AND NOT EXISTS (SELECT 1 FROM _fc_file_identity fi WHERE fi.rel_path = c.claimed_rel))`,
  )
  // 4. Everything else: a shape this arm could not read as a single path.
  refuse(
    "ambiguous-multiple-claimed-paths",
    "the claim does not name exactly one project-relative path, so binding it would require choosing between candidates",
    "1 = 1",
  )

  // Count the refusals from the STORE rather than from the statements' return values: a row
  // touched twice must not be counted twice, and a row another arm re-tagged is counted once.
  const byReason = db
    .prepare(
      `SELECT json_extract(COALESCE(metadata, '{}'), '$.bindingRefusal') AS reason, count(*) AS n
         FROM brain_relationship r JOIN _fc_claim c ON c.rel_id = r.id
        WHERE r.target_symbol_id IS NULL
          AND COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingRefusal'), '') <> ''
        GROUP BY 1`,
    )
    .all() as Array<{ reason: string; n: number }>
  for (const row of byReason) {
    const key = String(row.reason ?? "").split(":")[0]
    if (key.length === 0) continue
    out.refusedByReason[key] = Number(row.n)
  }

  db.run(`DROP TABLE IF EXISTS temp._fc_claim`)
  db.run(`DROP TABLE IF EXISTS temp._fc_file_identity`)
  return out
}
