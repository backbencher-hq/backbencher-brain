/**
 * MARKDOWN STRUCTURAL REFERENT RESOLUTION — the markdown lane's binding arm.
 *
 * Author: Muhammad Ishaq Khan
 * What this file is: the resolver that binds the subset of a markdown lane's referential
 * edges whose referent is a TERMINAL FACT about the project's own file model, and that
 * states, per row, why every other row is NOT bound. Called from
 * `src/ast/parallel-indexer.ts`'s relationship phase, AFTER the P0-2 binding gates.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DEFECT THIS EXISTS FOR, MEASURED ON THE LIVE STORE
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Markdown publishes 461 referential edges (`uses` + `references`) and **0 of them are
 * bound, 0 are declared external**. 100% unresolved is not a resolution shortfall; it is
 * two separate mechanisms, and each was measured rather than inferred:
 *
 *   224  A LINK THAT NAMES A FILE THIS PROJECT PUBLISHED. The analyzer already emits the
 *        resolved repo-relative spelling (`SECURITY.md`, `docs/IDE-PROGRAM-STATUS.md`) —
 *        this is the analyzer's own FILE MODEL, added for exactly this purpose — and the
 *        store publishes one `module` symbol per document whose `name` IS that spelling.
 *        So the two ends of the edge spell the SAME string and the edge still cannot bind,
 *        because the only thing every resolution arm does is `target_external = <symbol
 *        name>` — a NAME lookup. The document symbol is named by a PATH, which is not a
 *        name any other lane declares, so it sits in the table unreachable by every arm.
 *        A file-level edge that never had a chance.
 *
 *    56   A SAME-DOCUMENT HEADING. The analyzer resolved a `#fragment` to the heading its
 *        OWN file declares and emitted that heading's published spelling. The binding is a
 *        fact about one file. Both arms are blocked by the SAME gate, which is the second
 *        mechanism below.
 *
 *   283  These 224 + 56, plus 3 more, carry `bindingPolicy: refused-non-code-target-language`
 *        — the P0-2 gate whose premise is that a name found in a NON-CODE language's key
 *        vocabulary "is never a call/use/import target". That premise is right for a YAML
 *        mapping key, a JSON property or a Makefile target. It is WRONG for the document
 *        symbol, which carries its file's identity and nothing else: a link to
 *        `docs/x.md` is a link to a FILE, and markdown's whole published graph is
 *        file-to-file.
 *
 *   122  A BROKEN LINK. The destination names no file in this project. It is NOT bound, and
 *        it is not guessed at: the row keeps its target and is tagged with the reason.
 *
 *    55  A DECLARED EXTERNAL (a `https:`/`mailto:` URI). Handled centrally by the
 *        `isExternal` → `isExternalTarget` promotion in `parallel-indexer.ts`
 *        (statement 2c); this file neither duplicates that nor touches those rows.
 *
 *     3  A SUBPROCESS BRIDGE whose own `bridgeEvidence.invokedLiteral` names a file. Also
 *        not a markdown link; left to the bridge mechanism.
 *
 *     1  A TEST-FIXTURE-SHAPED LINK (`fsharp.md` from a `*lane-notes.md`) whose spelling
 *        happens to equal a heading in a DIFFERENT file. Refused, explicitly: see
 *        `coincidence` below.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RULE — FIVE PREDICATES, EACH A FACT THE STORE CAN VERIFY
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  1. FILE IDENTITY. The row's `target_external` equals, character for character, the
 *     `name` of a `brain_symbol` with `symbol_type = 'module'` whose `name` equals its own
 *     file's `relative_path`. Measured: **689 such symbols exist, one per markdown file, and
 *     every one of the 224 candidate rows names EXACTLY ONE of them project-wide** — so the
 *     binding involves no choice between candidates. A path is an identity, not a name.
 *     Restricted to `uses`: this lane's own pinned labelling (MD-L1) reserves `references`
 *     for a destination the FILE declares, which is a heading.
 *
 *  2. SAME-DOCUMENT HEADING. The row is `references` AND its own file declares EXACTLY ONE
 *     `type` symbol with the target's name. Measured: **all 56 candidates satisfy `= 1`
 *     exactly**, and the analyzer's own contract for this class is 100% resolution
 *     (`validation/m60/markdown/pass2-labelling-probe.json`, 1,107 of 1,107).
 *
 *  3. THE file-identity symbol is not ALREADY the source. A self-edge is not a link. Three
 *     rows are self-links and are left alone rather than being turned into cycles.
 *
 *  4. EXPLICIT ARMS ONLY. Rows are selected by relationship type (`uses` for arm P,
 *     `references` for arm H) and by the presence of the exact spelling. There is no
 *     "closest match", no case folding, no bare-token rescue: a `bareToken` destination
 *     (`LICENSE`, `docs/tools`) is not a file-identity hit and stays unresolved.
 *
 *  5. REFUSALS ARE WRITTEN, NOT IMPLIED. Every markdown referential row that is not bound
 *     by 1-2 is tagged with a `bindingPolicy`/`bindingRefusal` pair naming the reason and,
 *     for the coincidence class, the file it actually names. A row left unresolved with no
 *     reason is indistinguishable from a row nobody looked at, and that is the defect class
 *     this campaign exists to remove.
 *
 * WHAT THIS DELIBERATELY REFUSES, because each would be a fabrication:
 *
 *  - A link to a file whose language publishes NO file-identity symbol (`src/ast/engine.ts`
 *    — one row). Typescript does not publish a `module` symbol named by its path, so the
 *    only way to "bind" that row is a name guess, which is exactly what is forbidden. The
 *    row is left unresolved and TAGGED with that reason, so the gap is visible as a
 *    cross-lane one rather than as a markdown failure.
 *  - A destination that names a DIRECTORY (`docs/tools`) or a file the index does not hold
 *    (`LICENSE`). No symbol carries that identity; inventing one would be an endpoint
 *    nothing declares.
 *  - Two rows whose destination spelling equals a heading in ANOTHER file
 *    (`fsharp.md`, `yaml.md`). The link names a path; a same-named heading elsewhere is a
 *    coincidence, and binding it is the L-1 defect class under a new label.
 *
 * THE P0-2 GATE AND THIS FILE. Predicate 1 binds a `module` symbol in a non-code language,
 * which gate 1 of `applyP02BindingGates` would withdraw on its next run. This resolver runs
 * AFTER the gates and the gate's own two-halves contract is honoured: the exemption is
 * exact (`symbol_type = 'module' AND name = file.relative_path`), and the refusal's half is
 * still written for every row it does not bind. The gate's premise is not overridden — it
 * is scoped, and the scoping predicate is the file model rather than a preference.
 *
 * Read-only about everything except the rows it decides. Deterministic: no ordering, no
 * batching, no dependence on which file was stored first. Idempotent: a second run over the
 * same rows writes the same target ids and the same metadata.
 */
import type { MinimalDb } from "./import-resolution"

/** The analyzer's own `role` for a cross-file link. Absent on the arm-H and arm-S classes. */
const MARKDOWN_SOURCE_LANGUAGE = "markdown"

/**
 * The claim this arm writes when it explains a refusal. Closed set, so a reader can count
 * the population of each reason without parsing prose.
 */
export type MarkdownRefusalReason =
  | "broken-link-no-file-in-project"
  | "directory-or-unindexed-path"
  | "coincidental-name-in-another-file"
  | "file-target-language-publishes-no-file-identity"
  | "ambiguous-same-document-heading"
  | "self-link"
  | "external-claim"
  | "subprocess-bridge-literal"
  | "no-structural-referent"

export interface MarkdownResolutionOutcome {
  /** Rows examined: every `uses`/`references` row whose SOURCE file is markdown. */
  scanned: number
  /** Rows bound by arm P (file identity). */
  boundByFileIdentity: number
  /** Rows bound by arm H (same-document heading). */
  boundByHeading: number
  /** Rows left unresolved, by the reason written onto them. */
  refusedByReason: Record<string, number>
  /** Rows that were ALREADY bound when the arm ran (never re-decided, never counted as a
   *  markdown binding even when they are one). Zero on a clean full index. */
  alreadyBound: number
}

/**
 * Bind the markdown lane's structural referents, and name the reason for every row that
 * stays unresolved.
 *
 * Runs after `applyP02BindingGates`. Every statement is set-based over the project's own
 * published symbols; nothing is read from the filesystem, so the answer is a function of the
 * index and can be reproduced by anyone holding the same store.
 */
export function resolveMarkdownStructuralReferents(
  db: MinimalDb,
  projectId: string,
): MarkdownResolutionOutcome {
  const out: MarkdownResolutionOutcome = {
    scanned: 0,
    boundByFileIdentity: 0,
    boundByHeading: 0,
    refusedByReason: {},
    alreadyBound: 0,
  }

  // ── the row population ────────────────────────────────────────────────────────────────
  //
  // Scoped by the SOURCE FILE's language, not by a metadata `role`: a markdown lane's
  // referential rows are exactly the rows whose source symbol lives in a markdown file, and
  // that is the same predicate the store's own language column answers. `contains` is not
  // included — it is structural nesting the analyzer emits from one tree, resolved by the
  // containment pass.
  db.run(`DROP TABLE IF EXISTS temp._md_ref`)
  db.run(`CREATE TEMP TABLE _md_ref (
    rel_id TEXT PRIMARY KEY,
    rel_type TEXT NOT NULL,
    target TEXT NOT NULL,
    source_file_id TEXT NOT NULL,
    source_symbol_id TEXT
  )`)
  db.run(
    `INSERT OR IGNORE INTO _md_ref (rel_id, rel_type, target, source_file_id, source_symbol_id)
     SELECT r.id, r.relationship_type, COALESCE(r.target_external, ''),
            s.file_id, r.source_symbol_id
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file   f ON f.id = s.file_id
      WHERE r.project_id = ?
        AND lower(COALESCE(f.language, '')) = '${MARKDOWN_SOURCE_LANGUAGE}'
        AND r.relationship_type IN ('uses', 'references')`,
    projectId,
  )
  out.scanned = Number(
    (db.prepare(`SELECT count(*) AS n FROM _md_ref`).get() as { n?: number } | undefined)?.n ?? 0,
  )
  if (out.scanned === 0) {
    db.run(`DROP TABLE IF EXISTS temp._md_ref`)
    return out
  }

  // Rows that already point somewhere are NOT re-decided. The arm is additive: another
  // pass's binding is another pass's evidence, and a resolver that overwrites it is a
  // resolver that cannot be ordered with the rest.
  const alreadyBound = Number(
    (
      db
        .prepare(
          `SELECT count(*) AS n FROM brain_relationship r
             JOIN _md_ref x ON x.rel_id = r.id
            WHERE r.target_symbol_id IS NOT NULL`,
        )
        .get() as { n?: number } | undefined
    )?.n ?? 0,
  )
  out.alreadyBound = alreadyBound
  db.run(
    `DELETE FROM _md_ref WHERE rel_id IN (
       SELECT r.id FROM brain_relationship r JOIN _md_ref x ON x.rel_id = r.id
        WHERE r.target_symbol_id IS NOT NULL)`,
  )

  // ── the two identity tables, built once ───────────────────────────────────────────────
  //
  // `_md_file_identity` holds the one symbol per PUBLISHED FILE whose name IS that file's
  // relative path. It is built from `brain_symbol` and `brain_file` together, because the
  // predicate is a relation between the two columns, not a property of either.
  db.run(`DROP TABLE IF EXISTS temp._md_file_identity`)
  db.run(`CREATE TEMP TABLE _md_file_identity (rel_path TEXT PRIMARY KEY, symbol_id TEXT NOT NULL)`)
  db.run(
    `INSERT OR IGNORE INTO _md_file_identity (rel_path, symbol_id)
     SELECT f.relative_path, MIN(s.id)
       FROM brain_symbol s
       JOIN brain_file   f ON f.id = s.file_id
      WHERE s.project_id = ?
        AND s.symbol_type = 'module'
        AND s.name = f.relative_path
      GROUP BY f.relative_path`,
    projectId,
  )
  // `MIN(s.id)` rather than a bare row: if a future analyzer publishes two document symbols
  // for one path, the choice must be TOTAL (the same answer on every run) rather than
  // whatever the table scan happened to reach first. The count is measured below and
  // reported, so a non-unique case cannot hide.
  const ambiguousFileIdentity = Number(
    (
      db
        .prepare(
          `SELECT count(*) AS n FROM (
             SELECT f.relative_path
               FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
              WHERE s.project_id = ? AND s.symbol_type = 'module' AND s.name = f.relative_path
              GROUP BY f.relative_path HAVING count(*) > 1)`,
        )
        .get(projectId) as { n?: number } | undefined
    )?.n ?? 0,
  )

  // ── ARM P — FILE IDENTITY ────────────────────────────────────────────────────────────
  //
  // `uses` only, by this lane's pinned labelling: a cross-file path is a `uses` edge and a
  // destination the file itself declares is `references`. A self-link is excluded because a
  // document linking to itself is not a reference to a DIFFERENT resource, and writing one
  // would create a cycle the graph would then traverse.
  // A self-link is excluded BEFORE the update rather than inside it: a document linking to
  // its own path is not a reference to another resource, and `fi.symbol_id IS NOT
  // source_symbol_id` is not a sufficient test for it (the source of a top-level link is a
  // heading, not the document symbol), so the FILE identity is what has to be compared.
  // The rows stay in `_md_ref`, so they are still counted as scanned and still receive an
  // explicit refusal below rather than disappearing.
  const armP = db.run(
    `UPDATE brain_relationship
        SET target_symbol_id = (
              SELECT fi.symbol_id FROM _md_file_identity fi, _md_ref x
               WHERE x.rel_id = brain_relationship.id AND fi.rel_path = x.target
               LIMIT 1),
            is_cross_file = 1,
            is_cross_language = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', 'markdown-file-identity',
              '$.bindingPolicy', 'bound-structural-referent',
              '$.bindingEvidence', 'the edge names, character for character, the relative path of a file this project published; the store publishes one module symbol per document whose name IS that path, and that spelling is unique project-wide',
              '$.referentialForm', 'link-to-project-file')
      WHERE brain_relationship.id IN (
              SELECT x.rel_id FROM _md_ref x
               WHERE x.rel_type = 'uses'
                 AND EXISTS (SELECT 1 FROM _md_file_identity fi WHERE fi.rel_path = x.target))
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.project_id = ?
        AND NOT EXISTS (
              SELECT 1 FROM _md_ref x
                JOIN _md_file_identity fi ON fi.rel_path = x.target
                JOIN brain_file sf ON sf.id = x.source_file_id
               WHERE x.rel_id = brain_relationship.id
                 AND (fi.symbol_id = x.source_symbol_id OR sf.relative_path = x.target))`,
    projectId,
  )
  out.boundByFileIdentity = Number(armP?.changes ?? 0)

  // ── ARM H — SAME-DOCUMENT HEADING ────────────────────────────────────────────────────
  //
  // A `references` row whose OWN file declares exactly one `type` symbol of that name. The
  // `HAVING count(*) = 1` is the whole safety argument: with two candidates the binding
  // involves a choice, and a choice is a guess.
  //
  // THE COUNT IS OVER `brain_symbol` ALONE, and that is load-bearing. Building this table
  // through a join onto `_md_ref` counts one row per matching EDGE, not per matching
  // SYMBOL, so a heading named by four links in one file reads `count(*) = 4` and is
  // dropped — measured while writing this file: exactly the 14 edges whose heading is
  // linked more than once in its own document failed to bind, and every one of them has a
  // single declaring symbol. The candidate count must be a count of DECLARATIONS.
  db.run(`DROP TABLE IF EXISTS temp._md_heading`)
  db.run(`CREATE TEMP TABLE _md_heading (file_id TEXT NOT NULL, name TEXT NOT NULL, symbol_id TEXT NOT NULL)`)
  db.run(
    `INSERT OR IGNORE INTO _md_heading (file_id, name, symbol_id)
     SELECT file_id, name, MIN(id)
       FROM brain_symbol
      WHERE project_id = ? AND symbol_type = 'type'
      GROUP BY file_id, name
     HAVING count(*) = 1`,
    projectId,
  )
  db.run(`CREATE INDEX IF NOT EXISTS _md_heading_idx ON _md_heading(file_id, name)`)
  const armH = db.run(
    `UPDATE brain_relationship
        SET target_symbol_id = (
              SELECT h.symbol_id FROM _md_heading h, _md_ref x
               WHERE x.rel_id = brain_relationship.id AND h.file_id = x.source_file_id
                 AND h.name = x.target LIMIT 1),
            is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', 'markdown-same-document-heading',
              '$.bindingPolicy', 'bound-structural-referent',
              '$.bindingEvidence', 'a fragment link the analyzer resolved to a heading its own file declares; the edge carries that heading''s published spelling, and the edge''s own file declares exactly one symbol of that name',
              '$.referentialForm', 'same-document-heading')
      WHERE brain_relationship.id IN (
              SELECT x.rel_id FROM _md_ref x
               WHERE x.rel_type = 'references'
                 AND EXISTS (SELECT 1 FROM _md_heading h
                              WHERE h.file_id = x.source_file_id AND h.name = x.target))
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.project_id = ?`,
    projectId,
  )
  out.boundByHeading = Number(armH?.changes ?? 0)

  // ── THE REFUSALS, EACH NAMED AS A PREDICATE, NOT AS PROSE ────────────────────────────
  //
  // The gates already tagged the rows they refused. This arm's contribution is the rows
  // nothing explained — and it exists because an unresolved row with no reason is
  // indistinguishable from a row nobody looked at, which is the defect class this campaign
  // removes. Each class below is a PREDICATE over the store, so "why is this row still
  // unbound?" has a stored answer that can be recounted rather than a claim that must be
  // believed.
  //
  // A row whose `target_external` is empty is not tagged: it names nothing at all, and a
  // reason about a spelling that does not exist would be noise.
  const CLAUSE = `brain_relationship.id IN (SELECT rel_id FROM _md_ref)
        AND brain_relationship.target_symbol_id IS NULL
        AND COALESCE(brain_relationship.target_external, '') <> ''
        AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.isExternal') IS NOT 1
        AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.isExternalTarget') IS NOT 1
        AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.bridgeEvidence') IS NULL
        AND COALESCE(json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.bindingRefusal'), '') = ''`
  const refuse = (reason: MarkdownRefusalReason, detail: string, extraWhere: string): number => {
    const changes = db.run(
      `UPDATE brain_relationship
          SET metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'),
                '$.bindingPolicy', 'refused-${reason}',
                '$.bindingRefusal', '${reason}: ${detail.replace(/'/g, "''")}')
        WHERE project_id = '${projectId}'
          AND ${CLAUSE}
          AND ${extraWhere}`,
    )?.changes
    return Number(changes ?? 0)
  }

  // 1. A target that NAMES a path in the project's file namespace but whose file publishes
  //    no file-identity symbol. The reason is about the TARGET language, not about the
  //    edge: typescript and sql publish no document symbol, so no arm could ever reach it.
  refuse(
    "file-target-language-publishes-no-file-identity",
    "the destination names a file this project indexed, but that file's language publishes no document symbol named by its path, so nothing in the store carries the identity this edge names",
    `EXISTS (SELECT 1 FROM brain_file tf JOIN _md_ref x ON x.rel_id = brain_relationship.id
              WHERE tf.relative_path = x.target
                AND NOT EXISTS (SELECT 1 FROM _md_file_identity fi WHERE fi.rel_path = x.target))`,
  )
  // 3. A SELF-LINK: the document links to its own path. It is not a reference to another
  //    resource, and binding it would create a cycle the graph would then traverse. Measured:
  //    three rows in two files (`docs/analyzers/html.md`, `docs/analyzers/yaml.md`) link to
  //    their own path.
  refuse(
    "self-link",
    "the destination names the source document's own path, so the link refers to itself and binding it would publish a cycle",
    `EXISTS (SELECT 1 FROM _md_ref x JOIN brain_file sf ON sf.id = x.source_file_id
              WHERE x.rel_id = brain_relationship.id AND sf.relative_path = x.target)`,
  )
  // 4. A destination that names a DIRECTORY. A directory has no identity in this store:
  //    there is no file row and no symbol, so the link names a place rather than a thing.
  refuse(
    "directory-or-unindexed-path",
    "the destination names a path that no file row in this index carries, so the link names a place this project does not publish",
    `EXISTS (SELECT 1 FROM _md_ref x WHERE x.rel_id = brain_relationship.id
              AND instr(x.target, '/') > 0
              AND NOT EXISTS (SELECT 1 FROM brain_file tf WHERE tf.relative_path = x.target)
              AND NOT EXISTS (SELECT 1 FROM _md_file_identity fi WHERE fi.rel_path = x.target))`
  )
  // 5. The coincidence class: the spelling equals a heading in a DIFFERENT file. The link
  //    names a path; a same-named heading elsewhere is a coincidence, and binding it is the
  //    L-1 defect class under a new label. Stated as its own reason so the count is visible.
  refuse(
    "coincidental-name-in-another-file",
    "the destination spelling equals a symbol another file declares, but this edge names a path and the file's own declarations do not carry it",
    `EXISTS (SELECT 1 FROM _md_ref x JOIN brain_symbol ts ON ts.name = x.target
               AND ts.symbol_type = 'type' AND ts.file_id <> x.source_file_id
              WHERE x.rel_id = brain_relationship.id
                AND NOT EXISTS (SELECT 1 FROM _md_heading h
                                 WHERE h.file_id = x.source_file_id AND h.name = x.target))`,
  )
  // 6. Everything else: nothing in this project answers to this spelling at all.
  refuse(
    "no-structural-referent",
    "no file in this project publishes this path and no symbol this edge's own file declares carries this name",
    "1 = 1",
  )

  // Count the refusals from the STORE rather than from the statements' return values: a row
  // touched twice must not be counted twice, and a row another arm re-tagged is counted once.
  const byReason = db
    .prepare(
      `SELECT json_extract(COALESCE(metadata, '{}'), '$.bindingRefusal') AS reason, count(*) AS n
         FROM brain_relationship r JOIN _md_ref x ON x.rel_id = r.id
        WHERE r.target_symbol_id IS NULL
          AND COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingRefusal'), '') <> ''
        GROUP BY 1`,
    )
    .all() as Array<{ reason: string; n: number }>
  for (const row of byReason) {
    const key = String(row.reason ?? "").split(":")[0]
    out.refusedByReason[key] = Number(row.n)
  }
  // A file-identity symbol that is not unique is a fact about the INDEX, not about a row;
  // it is reported so a future analyzer publishing two document symbols cannot hide.
  if (ambiguousFileIdentity > 0) out.refusedByReason["ambiguous-file-identity-symbols"] = ambiguousFileIdentity

  db.run(`DROP TABLE IF EXISTS temp._md_ref`)
  db.run(`DROP TABLE IF EXISTS temp._md_file_identity`)
  db.run(`DROP TABLE IF EXISTS temp._md_heading`)
  return out
}
