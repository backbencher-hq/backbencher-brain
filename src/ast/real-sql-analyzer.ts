/**
 * Author: Muhammad Ishaq Khan
 *
 * SQL analyzer. A SQL file is a SCHEMA, not a program: the declarations are the product, the
 * relationships are containment plus data dependencies, and there is no import graph in the language
 * sense (psql's `\i`/`\ir` and `CREATE EXTENSION` are the two file/unit dependencies it does emit).
 *
 * Relationship types it EMITS — **SEVEN of the live fourteen, AND THE DENOMINATOR IS SEVEN TOO:
 * the lane reads 7/7.** The other seven are RULED, not pending: five EXCLUSIONS (renders · decorates
 * · mixes_in · part_of · extends) and TWO ZERO-EMISSION FACTS (implements · exports). **NO TYPE IS IN
 * GRAMMAR REMEDY PENDING**, and that is a MEASURED state, not a hope: every ruling rests on a
 * measurement that names its construct and COUNTS it (`validation/m14/measurements/sql-ruling-census.json`
 * · `validation/m14/measurements/sql-extends-sites.json` · `validation/m14/measurements/sql-grammar-nodes.json`),
 * and each ruling names WHICH RUNG OF THE REMEDY LADDER WAS UNAVAILABLE AND WHY. This list is
 * MEASURED, not asserted (whole admitted population: 2,125 `.sql` files across the **21 repositories
 * that carry them** — the corpus holds 202 git checkouts, 199 of them symlinked, and the other 181 carry
 * no `.sql` file at all; the gate's own walk counts the same 21 (`incoming-gate.ts:526` adds a repo per
 * ADMITTED file), and the two must agree or the cell's repo count is a different number from the
 * gate's. 0 parse failures; `script/m14/sql-population.ts`):
 * ⚠ THE COUNTS ARE ONLY THE COUNTS **IF THE GRAMMAR IS HANDED OVER**, and that is not a detail:
 * `analyze` is SYNCHRONOUS and cannot build a parser for its own recovery passes, so the
 * declaration-resync pass and the EXECUTE-literal pass are SILENTLY INERT without the hand-over
 * (`acquireParser()` fails, the pass takes its `resyncSkipped`/`executeSkipped` branch, and the file
 * is reported as analysed anyway). An instrument that calls the analyzer directly MUST do what
 * `src/ast/engine.ts:1705-1714` and `script/m14/run-fixtures.ts:765-769` do — `setGrammar` on the
 * CLASS, not on `Class.constructor`. Measured with the hand-over MISSING, this lane's own census
 * under-counted the whole population by 260 edges (calls 3,894 vs 3,929 · uses 9,254 vs 9,317 ·
 * contains 12,142 vs 12,255 · references 5,992 vs 6,041) with no error and no visible counter.
 * The numbers below are the HANDED-OVER ones.
 *   calls 3,929 · uses 9,317 · contains 12,264 · references 6,041 · imports 63 · instantiates 21 ·
 *   overrides 8.
 *
 * ⚠ `extends` — **RULED (grammar-absence), NOT PENDING, AND THE RULING IS A MEASUREMENT ON BOTH
 * HALVES.** The analyzer DOES emit it — it has TWO emission paths, the `ALTER TABLE c INHERIT p`
 * mis-parse (the wired grammar reads the clause as a column named INHERIT) and the REAL NODE
 * (`inherit_clause` on `CREATE TABLE c (...) INHERITS (p)` and `inherit_specification` on
 * `ALTER TABLE c INHERIT p`), which the R2 grammar patch adds. It fires ZERO times on this corpus.
 * **GRAMMAR-SIDE (0 of 594):** over the SERVED build's FULL node-type inventory — 594 named types,
 * 825 ids, served digest 848e081247247db54545d4122a394dad3c85f79bb96a5713dbd658081b8eb819, read from
 * the LIVE language (`validation/m14/measurements/sql-grammar-nodes.json`) — **0 node types carry a
 * table's parent**. The 9 carrier names scanned (`inherit_clause` · `inherit_specification` ·
 * `keyword_inherit` · `keyword_inherits` · `table_inheritance` · `parent_table` · `inheritance_clause`
 * · `table_parent` · `inherit`) are ALL ABSENT, and the scan is over the WHOLE inventory, not over the
 * nodes the population reaches. The only parent-shaped names in all 594 are `table_partition`
 * (PostgreSQL DECLARATIVE PARTITIONING — a row-level storage division, which is the `part_of` near
 * miss, NOT an inheritance parent) and `parenthesized_expression` (a grouping).
 * **POPULATION-SIDE (0 sites):** over the whole admitted population the construct has **0 STATEMENT
 * sites** — the 6 lexical hits of `INHERIT`/`INHERITS` are ALL inside comments, classified by the
 * grammar's own comment nodes, and `CREATE TABLE ... INHERITS (...)` occurs 0 times
 * (`validation/m14/measurements/sql-extends-sites.json`, `script/m14/sql-extends-sites.ts`).
 * **⇒ WHICH RUNG WAS UNAVAILABLE, AND WHY (a rung that is merely HARD is not a reason):** **R1 is
 * UNAVAILABLE** — the published package @derekstride/tree-sitter-sql@0.3.11 enumerates 527 named types
 * and carries no inheritance production either, and @l1xnan/tree-sitter-sql@0.4.7 and
 * tree-sitter-sql-bigquery@0.8.0 were REFUSED on G1 damage / G2 identity / G3 output
 * (`reviews/m60-sql-grammar-l1xnan-047-refused.md`). **R2 IS DEMONSTRATED AVAILABLE BUT NOT
 * APPLICABLE TO THE SERVED BYTES** — the patch BUILDS and turns the fixture red->green (4 `extends`
 * edges, 0 forbidden), but the patched build is the PUBLISHED package plus 4 node types (531 named)
 * while the SERVED build is a LOCAL FORK with 594 named types, 67 of which the published package
 * lacks, and the fork's SOURCE is unrecoverable, so the patched grammar cannot be merged into it —
 * wiring it would REPLACE the served bytes and drop the fork's 67 node types, changing every count
 * the fleet has measured against them (`reviews/m60-sql-grammar-remedy-r2-inherits.md`). **R3 is
 * UNAVAILABLE, AND THIS IS THE MEASUREMENT THAT DECIDES IT** — 0 of the served build's 594 node types
 * carry a table's parent, and the 0 population sites mean no existing node type ever receives one.
 * **⇒ FALSIFIER (each names a construct an instrument in the tree COUNTS):** a `extends` edge in any
 * edge set over the admitted population, OR a parent-carrying node type in the served build's
 * inventory, OR an `inherit_clause`/`inherit_specification` node in a parse of any admitted file.
 * This header used to say the analyzer "does NOT emit `extends`" and it was FALSE: the claim
 * contradicted this file's own code at the emission site. The measurement that decides it is in
 * `validation/m14/verification/SQL-VERDICT-2026-10-21.md`.
 *
 * ⚠ THE OTHER SIX TYPES, and each one's CLASS is NAMED, because a class is not a preference.
 * (An UNCLASSIFIED type stays in the denominator — see the lane brief §1.)
 *
 *   TWO ZERO-EMISSION FACTS — **not coverage blocks, and PERMANENT.** These are measured facts
 *   about THIS ANALYZER'S BEHAVIOUR: each is emitted 0 times over the whole admitted population, and
 *   its name occurs in this file ONLY as an `evidenceClassFor` switch arm — there is NO emission site
 *   for either, so no grammar change could make the analyzer attempt it. Their falsifier is an
 *   emission site, or an edge, appearing:
 *   `exports`   — SQL's visibility scope is the DATABASE and nothing in a SQL file enumerates what it
 *                 publishes; 0 of the 592 node types contain `export` (SQL-D29).
 *   `implements`— SQL has no interface type and no supertype clause; 0 of the 592 contain
 *                 `implement`, `interface` or `super` (SQL-D16, re-measured 2026-10-21).
 *
 *   FOUR RULED, and each names THE RUNG that was unavailable and why — and the reason is NOT
 *   difficulty: **no `.sql` text IS the construct**, so no rule over SQL text can produce one (R2);
 *   R1 is unavailable for the same reason and R3 because the construct does not occur. The
 *   near-miss census for each is measured AT AST LEVEL:
 *   `renders`   — the value's source construct is a JSX/template element; the pinned grammar has no
 *                 `jsx_*` and no `template*` node type; AST-LEVEL census 0 sites (SQL-D27).
 *   `decorates` — the source construct is a decorator; no `decorator` node type; AST-LEVEL census
 *                 0 sites. The nearest SQL analogue is `COMMENT ON … IS …`, a SEPARATE statement
 *                 (SQL-D27).
 *   `mixes_in`  — the source construct is dart's `mixins`/`mixin_application`; no `mixin*` and no
 *                 `with_clause` node type; AST-LEVEL census 0 sites — the nearest analogue (a table
 *                 mixing in a parent's columns) is 0 of the 1,527 `ALTER TABLE` sites (SQL-D27).
 *   `part_of`   — the value's source construct is a Dart file-level `part_directive`/`part_of_directive`
 *                 and the pinned grammar carries NEITHER; the four "part" node types it DOES have
 *                 (`keyword_partition`, `keyword_partitioned`, `table_partition`, `partition_by`) are
 *                 PostgreSQL's PARTITIONING, a different construct, and the `PARTITION OF <parent>`
 *                 form's parent name does NOT survive the parse — **2 sites in the whole population,
 *                 and the name survives at NEITHER, for two different measured reasons: one site has
 *                 no identifier node at all, the other an identifier node whose TEXT IS EMPTY**
 *                 (SQL-D28). **⇒ THE NEAR MISS IS NOT ZERO, AND IT CARRIES A SECOND R2 CANDIDATE
 *                 (a `partition_of` clause holding the parent's name) — WHICH IS NOT TAKEN, because
 *                 whether a partition being part of a partitioned table is the SAME RELATION as a
 *                 Dart program-level part directive is the VOCABULARY PROPOSAL'S QUESTION: see
 *                 `validation/m14/verification/SQL-VERDICT-2026-10-21.md` §6.5.**
 *
 * Grammar: `wasm/tree-sitter-sql.wasm` — **sha256 `848e081247247db54545d4122a394dad3c85f79bb96a5713dbd658081b8eb819`**
 * (the bytes the REGISTRY serves; a grammar citation is the BYTES, never a path and never a log line
 * — `script/m14/sql-grammar-binding-probe.ts` measures the production path, the registry, the
 * fixture suite and node_modules side by side, and for sql the path and the bytes AGREE). It is a
 * **LOCAL FORK** of `@derekstride/tree-sitter-sql@0.3.11` carrying **67 named types the published
 * package does not have**; the fork's source is unrecoverable from the record by four measured
 * checks, and the record's own old provenance was wrong about its own build. **THE PIN RECORD IS
 * `grammars/tree-sitter-sql/PIN.md`** — the three digests, the 67 names, every recovery check named,
 * and the R2 patch that this lane HAS taken and proven.
 *
 * ⚠ THE INVENTORY NUMBERS, because both have been misread before. The wasm enumerates 594 named node
 * types with 4 DUPLICATE spellings (`dollar_quote`, `cast`, `field`, `from`); the inventory gate
 * dedupes to 590 and adds the universal ERROR/MISSING pair = 592, of which this lane's spec classifies
 * 82 handled / 478 silent / 17 gaps / 25 decisions. The 478 silent rows are dominated by the
 * keyword/type-token class — a keyword is never a table and never a function (SQL-D3), and a type token
 * is not a declaration.
 *
 * ⚠ THE DIFFERENTIAL ORACLE IS **PARTIAL**, NOT ABSENT — this paragraph used to say it did not exist
 * and that was STALE. `script/m14/oracles/sql-truth.ts` (the lane's own, ~190 lines, sharing no
 * import and no helper with this file) landed on 2026-10-17 and is WIRED into
 * `script/m14/differential.ts` (:179 the import, :24679 the `lang === "sql"` branch, :25165 the
 * compared-label set `["contains", "references"]`). It derives table→column, table→index,
 * table→NAMED-constraint and column/constraint-level `REFERENCES`, reading the `object_reference`
 * POSITIONALLY after `keyword_references` — which is what keeps it independent while still
 * agreeing with SQL-D1 that a column's custom TYPE is not a reference. MEASURED on a 60-file draw
 * (`--repo duckdb --lang sql --sample 60`): files 60 · tree-truth 97 · covered 97 (100%) ·
 * MISSING 0 · analyzer-edges 101 · unexplained 4 (4%, all `contains`) · heuristic 0.
 * WHAT IS STILL UNDERIVED, and named so a partial oracle reads as partial and not as clean:
 * `calls`, `uses`, `imports`, `overrides`, `instantiates` — the oracle does not derive them, and
 * the compared set admits only the two labels it can support, because admitting a label with no
 * truth behind it would drop every analyzer edge of that label from the comparison and make the
 * lane read cleaner than the oracle can support. The lane's residual therefore stays UNFLOORED
 * until the canonical UNSCOPED sweep runs with a truth side for all eight emitted labels.
 *
 * Where the rest of the lane lives: docs/analyzers/history/sql-lane-notes.md · docs/analyzers/sql.md · spec
 * script/m14/spec/sql-completeness.json (buckets + SQL-D1..D29 + SQL-G1..G19) · fixtures
 * validation/m14/fixtures/sql/ (18 .sql, expectation pins, and the lane's census instruments) ·
 * measurements validation/m14/measurements/sql-{population,grammar-nodes,part-of-sites,construct-sites,gap-sites}.json ·
 * verification validation/m14/verification/SQL-STATE.md and SQL-VERDICT-2026-10-21.md.
 *
 * WHEN THIS FILE CHANGES, EDIT THESE TOO — a change here that skips them publishes a contract nobody
 * updated: `script/m14/spec/sql-completeness.json` (a new or removed emission moves a bucket or a gap
 * row) · `validation/m14/fixtures/sql/*.expectation.json` (the pins sections B and D read) ·
 * `validation/m14/fixtures/sql/lane-census.ts` and `contains-shape-probe.ts` (the lane's own
 * instruments) · `script/m14/completeness-inventory.ts` (Lead-owned: this lane's requiredKinds/docs
 * rows) · `docs/analyzers/sql.md` and `validation/m14/verification/SQL-STATE.md`.
 */
import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"

type SqlSymbol = ASTEngine.UniversalSymbol
type SqlRelationship = ASTEngine.UniversalRelationship

/**
 * A node's absolute position, when it came from a re-parsed slice rather than
 * the file's own tree. `analyze` records the base pass with the identity, and
 * the resync pass with the slice's own origin, so every emitted range is in
 * FILE coordinates no matter which parse produced the node.
 */
type Slice = { byteOffset: number; rowOffset: number; columnOffset: number }
const IDENTITY: Slice = { byteOffset: 0, rowOffset: 0, columnOffset: 0 }

/**
 * One tree, indexed once.
 *
 * `byType` holds every node of each type in DOCUMENT ORDER, which makes it sorted by
 * `startIndex` — the property `descendants` needs to turn "is this node inside that subtree"
 * from a walk into a binary search plus a bounded forward scan.
 *
 * `nodes` is keyed by `Node.id`, which web-tree-sitter documents as unique within a tree. It
 * carries the three things that would otherwise be recomputed per access: the node's children in
 * index order, its depth, and its `descendants` answer per type.
 *
 * `depth` is load-bearing rather than incidental. Byte ranges alone cannot separate a DESCENDANT
 * from an ANCESTOR that opens on the same byte: `statement` wrapping `insert` with no token
 * between them shares a start index, and when the wrapper adds nothing at the end it shares the
 * end too, so `start >= node.start && end <= node.end` accepts the wrapper as its own child's
 * descendant. Measured on the corpus before `depth` was added: **1,432 such queries in 1955
 * files**, every one an indexed count of 1 against a walked count of 0. Depth closes it, because
 * in a tree a candidate that starts no earlier, ends no later, and is DEEPER must be inside — a
 * candidate that is not inside is either shallower (an ancestor) or in a disjoint subtree, and a
 * disjoint subtree fails the interval test by construction.
 */
type TreeIndexNode = { children: Node[]; depth: number; descendants?: Map<string, Node[]> }
type TreeIndex = { byType: Map<string, Node[]>; nodes: Map<number, TreeIndexNode> }

type ParseState = {
  symbols: SqlSymbol[]
  relationships: SqlRelationship[]
  /** Per-bucket counts of edges whose target is a PostgreSQL or platform object
   *  rather than a project declaration. Reported so an unresolved edge can be
   *  READ correctly: `external` is a fact about the world, while an edge with
   *  neither a resolved symbol nor an external label is a genuine gap. */
  externalTargets?: Record<string, number>
  /** Absolute start indices of `statement` nodes already dispatched, so the deep
   *  walk does not re-process one the root walk handled. */
  nestedStatements: Set<number>
  /** CTE names declared by the TOP-LEVEL statement currently being processed.
   *
   *  The per-call set is rebuilt from `descendants(node, "cte")` for whatever
   *  node happens to be processed, so a reference inside a LATER CTE cannot see
   *  a name declared at the statement level and the alias leaks out as a table:
   *  `WITH a AS (SELECT 1 AS x), b AS (SELECT x FROM a) SELECT * FROM b`
   *  published `uses global->a` when the contract requires ZERO relationships. A
   *  local binding published as a table is a false edge, and a false edge is what
   *  sends a consumer looking for a table that does not exist.
   *
   *  Deliberately STATEMENT-scoped and nothing wider. A first attempt also walked
   *  the node's ANCESTORS for `cte` nodes, which over-reached: it collected names
   *  from the whole enclosing statement and so shadowed real tables outside the
   *  with-clause's actual scope, breaking four fixtures. The scope belongs to the
   *  statement, and only the statement. */
  localCtes: Set<string>
  /** First declaration of each replaceable name in this file, by 1-based line,
   *  keyed `kind:name` so two DIFFERENT objects that share a name cannot collide —
   *  and, for a FUNCTION or PROCEDURE, keyed `kind:name(argtype,argtype,…)` as well.
   *
   *  `CREATE OR REPLACE FUNCTION f` is a REPLACEMENT in PostgreSQL's own words,
   *  and the corpus carries it in quantity: 666 OR REPLACE declarations over the
   *  1,459-file census. Almost all of them replace a declaration made in ANOTHER
   *  file — a migration chain re-declaring what the previous migration declared —
   *  which a per-file analyzer cannot see. The events this analyzer CAN see are
   *  the ones where the earlier declaration is in the SAME file, and this map is
   *  what makes them visible.
   *
   *  The kind is part of the key because it is load-bearing, not decoration. With
   *  the name alone as the key, Hasura's `CREATE FUNCTION hdb_catalog.f()` at line
   *  7 and its `CREATE TRIGGER f` at line 25 counted as one redefinition, and they
   *  are two different objects that share a name. That was a documented intent with
   *  no implementation behind it until pass 2, and it is why the analyzer emitted
   *  22 `overrides` edges where the construct probe measured 15.
   *
   *  THE ARGUMENT TYPES ARE PART OF THE KEY, and that is the same defect one level
   *  down. PostgreSQL identifies a ROUTINE by (schema, name, input argument types),
   *  not by name: `CREATE OR REPLACE FUNCTION f(a int)` followed by
   *  `CREATE OR REPLACE FUNCTION f(a int, b int)` creates a SECOND function and
   *  replaces nothing — `\df f` returns two rows. Keyed on the name, the analyzer
   *  published a replacement the language does not perform. Measured on the
   *  60-file incoming-gate population: `overrides` emitted 14 edges and **0 of them
   *  resolved to exactly one declaration — all 14 were ambiguous**, and the
   *  ambiguous names are the corpus's own overloads (`overloaded` 2 declarations,
   *  `overloaded_default` 4, `overloaded_html_form` 3, `overloaded_unnamed_param`
   *  5). The count of declarations a target matched WAS the overload count, which
   *  is what a name-keyed identity predicts and what a signature-keyed one removes.
   *  VIEWS are deliberately NOT signature-keyed: PostgreSQL has no view overloading,
   *  so two `CREATE OR REPLACE VIEW v` really are one object replacing itself.
   *
   *  Only the INPUT types take part. `RETURNS TABLE (…)` declares OUT parameters,
   *  which are not part of the call signature; they are appended by
   *  `callableParameters` with `direction: "out"` and are filtered out here. */
  redeclared: Map<string, number>
  /** `${kind}:${name}` of every replaceable declaration already seen in this file,
   *  WITHOUT the signature. Its only job is to tell an OVERLOAD from a first
   *  declaration: a `CREATE OR REPLACE FUNCTION f(...)` whose signature is new but
   *  whose name this file already declares is a second function, not a replacement,
   *  and that suppression is counted in `ambiguity.overloadNotReplacementSkipped`
   *  rather than left as the silent absence of an edge. */
  routineNames: Set<string>
  /** `kind path line` of every include directive already recorded, so the resync
   *  and EXECUTE-literal passes cannot record the same `\ir` a second time. The
   *  relationship itself is deduplicated by type/source/target; this guards the
   *  `imports` ROW, which has no such dedup. */
  includeKeys: Set<string>
  imports: ASTEngine.ImportInfo[]
  exports: ASTEngine.ExportInfo[]
  relationshipKeys: Set<string>
  relationshipsByKey: Map<string, SqlRelationship>
  symbolKeys: Set<string>
  /** Absolute start-index keys of declarations already extracted, so the
   *  resync pass can add what the main pass missed without ever re-emitting one
   *  it already has. */
  declarationKeys: Set<string>
  symbolNames: Set<string>
  idCounts: Map<string, number>
  patterns: Set<string>
  /** Which parse the node currently being walked came from. */
  slice: Slice
  metadata: Partial<ASTEngine.FileMetadata>
  ambiguity: Record<string, number>
  /** The `module` symbol published for THIS file, and the name every file-level
   *  fact is sourced from. See `fileModuleName` for why the name is the basename
   *  with its extension and why the previous literal `global` bound to nothing. */
  fileModuleName: string
}

/**
 * SQL reserved words. A relationship target or a call target that is a reserved
 * word is never a table and never a function: the shipped grammar cannot parse
 * GRANT/REVOKE, so `REVOKE SELECT ON t FROM joe` put the ROLE name in a `from`
 * clause and the old code reported it as a table use; error recovery turned
 * `USING` and `FILTER` into call targets. Measured on 441 corpus files: 49 edges
 * to a keyword before this guard, 0 after.
 */
/**
 * Exported so the lane's own probes can ask the GUARD's question instead of
 * guessing at it. `validation/m14/fixtures/sql/adversarial-probe.mts` has to
 * distinguish "a qualified call was suppressed because it is a PostgreSQL catalog
 * builtin" from "a qualified call was dropped for an unexplained reason", and it
 * cannot do that from a hardcoded copy of these lists: a copy would drift, and a
 * drifted copy turns a working guard into a reported defect. Read-only by use —
 * both are `Set`s the probe only calls `has` on.
 */
export const SQL_KEYWORDS = new Set([
  "all", "alter", "analyze", "and", "any", "array", "as", "asc", "at", "authorization",
  "begin", "between", "both", "by", "cascade", "case", "cast", "check", "collate",
  "column", "comment", "commit", "concurrently", "conflict", "constraint", "copy",
  "create", "cross", "cube", "current", "current_date", "current_role", "current_time",
  "current_timestamp", "current_user", "database", "default", "deferrable", "deferred",
  "delete", "desc", "distinct", "do", "drop", "else", "end", "except", "execute",
  "exists", "explain", "false", "fetch", "filter", "first", "for", "foreign", "from",
  "full", "function", "generated", "global", "grant", "group", "grouping", "having",
  "if", "ilike", "in", "index", "initially", "inner", "inout", "insert", "intersect",
  "into", "is", "join", "key", "language", "last", "lateral", "leading", "left", "like",
  "limit", "local", "localtime", "localtimestamp", "natural", "not", "nothing", "null",
  "nulls", "offset", "on", "only", "or", "order", "out", "outer", "over", "overlaps",
  "partition", "preceding", "precision", "primary", "procedure", "range", "recursive",
  "references", "rename", "replace", "reset", "restrict", "returning", "revoke", "right",
  "rollback", "row", "rows", "savepoint", "schema", "select", "session_user", "set",
  "show", "similar", "some", "start", "table", "tablesample", "then", "to", "trailing",
  "transaction", "trigger", "true", "truncate", "union", "unique", "unknown", "unlogged",
  "update", "using", "vacuum", "values", "view", "when", "where", "window", "with",
])

/**
 * Functions the SQL itself provides. A call to one of these is a language
 * feature, not a dependency on a project symbol, so it must not become a `calls`
 * edge: the store would try to resolve it and fail, and `bb_graph` would show a
 * call into a table name. The previous 37-entry list missed most of what real
 * schemas use — `generate_series`, `jsonb_build_object`, `current_setting`,
 * `set_config` and `cardinality` were all measured leaking out of the corpus.
 */
/**
 * Is this target a PostgreSQL or platform object rather than a project
 * declaration? Returns the bucket name, or null.
 *
 * The four buckets are kept separate because they are different claims:
 *   postgresCatalog    a `pg_*` relation the migration genuinely reads
 *   informationSchema  an `information_schema` view, including a bare view name
 *   implicitSchema     `public`, which PostgreSQL creates in every database and
 *                      no migration ever declares
 *   platform           a hosted-platform object (Supabase `vault`, `auth`,
 *                      `storage`, `extensions`), which is real in the file and
 *                      absent from the repository by construction
 */
/**
 * Is `t` a PostgreSQL catalog relation name — `pg_class`, `pg_trigger_depth`, `pg_stat_…`?
 *
 * WAS `/^pg_[a-z_]+$/`, which was this lane's last regular expression. The brief's rule is that a
 * regex over analyzer text is a defect the lane owns, and the census
 * (`script/m12/verify-regex-census.ts`) classified it `needs_review` with an empty justification.
 *
 * The substitution is exact rather than approximate, and the difference between the two readings is
 * worth naming because it is the kind that silently widens a classifier:
 *   - `^pg_`        → `t.startsWith("pg_")`
 *   - `[a-z_]+`      → at least one further character, each `a`–`z` or `_`. `t.length > 3` is the
 *                     `+`, not a `*`: `pg_catalog` matches, a bare `pg_` does NOT, and the loop
 *                     bounds are `>= 97 && <= 122` on the CHAR CODE so no string comparison is
 *                     needed per character.
 *   - `$`            → the loop runs to `t.length`, so a trailing `.` or digit fails.
 * The input is an identifier already lifted off the parse tree by the caller, never source text, so
 * the defect class a regex invites here (matching a comment or a string literal, missing nested
 * syntax) did not apply — but the rule is not "regexes are wrong here", it is "this lane's regexes
 * are its debt", and a 4-line character scan settles it.
 *
 * Pinned by fixture `sqld12-external-targets`, which asserts the classification on both sides of
 * each boundary: `pg_catalog.pg_class` is `postgresCatalog`, and `pg_` alone, `pg_` followed by a
 * digit, and `pg_` followed by a dot are not.
 */
function isPostgresCatalogName(t: string): boolean {
  if (t.length <= 3) return false
  if (!t.startsWith("pg_")) return false
  for (let i = 3; i < t.length; i++) {
    const c = t.charCodeAt(i)
    if (c !== 95 && (c < 97 || c > 122)) return false
  }
  return true
}

const INFORMATION_SCHEMA_VIEWS = new Set([
  "columns", "tables", "views", "routines", "schemata", "sequences", "key_column_usage",
  "table_constraints", "constraint_column_usage", "referential_constraints",
  "check_constraints", "routine_parameters", "table_privileges", "column_privileges",
  "role_table_grants", "role_routine_grants", "trigger", "triggers", "views",
])
const PLATFORM_SCHEMAS = new Set(["vault", "auth", "storage", "extensions", "realtime", "graphql", "pgsodium", "pgtle"])

/**
 * The grammar's mode keywords on a `function_argument`.
 *
 * Read as NODE TYPES rather than searched for in the parameter's text, because a
 * parameter may legitimately be named `out` or `in` — `CREATE FUNCTION f(out int)`
 * declares a parameter whose TYPE is `int` and whose name is `out` — and a text
 * match cannot tell that from the mode keyword. The pinned grammar emits
 * `keyword_out` for the mode and `identifier` for the name, so the node type is
 * the discriminator the language itself provides.
 */
const MODE_KEYWORD_TYPES = new Set(["keyword_in", "keyword_out", "keyword_inout", "keyword_variadic"])

function classifyExternalTarget(
  target: string,
  qualified?: string,
  wholeQuotedName = false,
): "postgresCatalog" | "informationSchema" | "implicitSchema" | "platform" | "providedFunction" | null {
  if (qualified) {
    const q = qualified.toLowerCase()
    if (q.startsWith("information_schema.")) return "informationSchema"
    const qdot = q.indexOf(".")
    if (qdot > 0 && PLATFORM_SCHEMAS.has(q.slice(0, qdot))) return "platform"
  }
  const t = target.toLowerCase()
  // A dot in a SINGLE QUOTED identifier is part of the NAME, not a schema separator, and
  // the grammar already said which of the two this is. `SELECT * FROM "vault.secret"`
  // names one table called `vault.secret`; `SELECT * FROM vault.secret` names table
  // `secret` in schema `vault`. The first parses to ONE `literal` leaf, the second to two
  // leaves in an `object_reference`, so the distinction is a parse fact and not a guess.
  //
  // WHY IT MATTERS, measured. Before this the two spellings of the same SQL produced
  // DIFFERENT and both-wrong answers: `vault.secret` gave `uses global -> secret` with
  // `qualified: "vault.secret"` and `external: "platform"` (right), while `"vault.secret"`
  // gave `uses global -> vault.secret` with `external: "platform"` and NO qualification —
  // a project table relabelled as a Supabase vault object because a dot in its own name
  // was read as a schema. A consumer that reads `external` is being told the repository
  // talks to a hosted platform's `vault` schema, which is a fact about the file that is
  // not in the file. `metadata.quotedName` carries the parse fact in from `addTableEdge`
  // and `processCalls`, the two sites that emit a dotted target from a bare slot.
  if (!wholeQuotedName && t.startsWith("information_schema.")) return "informationSchema"
  if (INFORMATION_SCHEMA_VIEWS.has(t)) return "informationSchema"
  if (isPostgresCatalogName(t)) return "postgresCatalog"
  if (t === "public") return "implicitSchema"
  const dot = t.indexOf(".")
  if (!wholeQuotedName && dot > 0) {
    const schema = t.slice(0, dot)
    if (PLATFORM_SCHEMAS.has(schema)) return "platform"
  }
  return null
}

/**
 * A CALL TO A FUNCTION A SQL ENGINE OR A STOCK EXTENSION PROVIDES — the vocabulary behind
 * `external: "providedFunction"`.
 *
 * ## WHY THIS EXISTS, AND WHY IT IS NOT `SQL_BUILTINS`
 *
 * `SQL_BUILTINS` (below) answers the same question — "is this name the project's, or is it
 * provided?" — and answers it by SUPPRESSING the edge: `processCalls` drops the call before it is
 * published. That is the right treatment where the analyzer has decided the call is not a fact
 * worth an edge, and it is kept exactly as it was. It is the WRONG treatment for the names below,
 * for a reason that was measured rather than preferred: `plan`/`finish` and the other pgTAP
 * assertion helpers read as DANGLING CALLS — 597 pgTAP edges over the admitted corpus — because
 * the family is only half-listed in `SQL_BUILTINS` (it carries `is`, `isnt`, `matches`,
 * `throws_ok`, `lives_ok`, `results_eq`, `set_eq`), and a dropped edge reports nothing at all
 * while a labelled one states what the function is.
 *
 * So the edge is KEPT and LABELLED, which is this lane's existing contract for a PostgreSQL or
 * platform object (`classifyExternalTarget`, and the `postgresCatalog` arm that already sets
 * `isExternal`): "an edge with neither a resolved symbol nor an external label is a genuine gap".
 *
 * ## THE CLAIM, AND WHY IT CANNOT BE LAUNDERED
 *
 * `metadata.external = "providedFunction"` + `metadata.isExternal = true` is the arbiter's own
 * `owner` claim (`script/m14/incoming-rule.ts:56`, `:462`), and for a bare target it is verified
 * by a direct lookup (`:800-810`): the claim is consulted ONLY where the target has zero
 * declarations in the project (`:1148`), so
 *   * it can never re-label an edge that resolves or collides — a project that declares `plan`
 *     keeps its `plan` edges, because `classifyEdge` never reaches the claim at `decls > 0`;
 *   * it can never read `ext?` for a bare identifier, and it cannot manufacture a refutation;
 *   * it is still REFUTABLE in principle, which is the point: the marker is a statement about the
 *     POPULATION, and the lookup is what makes it true rather than a thing the lane asserted.
 * The guard at the call site is `!state.symbolNames.has(target)` — a file that declares the name
 * itself never gets an external label for it, which is the "CONTRADICTED" class the arbiter
 * reports for a per-file claim the edge's own file refutes.
 *
 * ## WHAT IS IN IT, AND WHAT IS DELIBERATELY NOT
 *
 * The names are the ones the admitted corpus actually calls, measured per provider
 * (`validation/m14/fixtures/sql/residual-buckets.json`, whole-population run, 2026-10-16), plus
 * the family members `SQL_BUILTINS` already names. A provider is listed only where it IS a stock
 * component of a SQL engine the corpus runs on:
 *
 *   pgTAP 595 edges · DuckDB 138 · PostgreSQL 66 · uuid-ossp 45 · SQLite 11 · pg_cron 2 · MSSQL 1
 *
 * NOT in it, and each is a different finding rather than a smaller one:
 *   * `wh_time_key`/`wh_date_key`/`wh_dim_key` (71 edges) are **boundary's own** sqltest helpers,
 *     created by that repository's Go test scaffolding. Their declaration is the project's, just
 *     not in SQL, so labelling them "provided" would be a false statement about the world — they
 *     stay unresolved.
 *   * the `aoc2022_*` macro family (~30 edges) is DECLARED in the corpus
 *     (`duckdb/benchmark/recursive_cte/aoc2022/load/day23.sql`, `CREATE MACRO`), so it is the
 *     analyzer's publication gap and not an external reference — and the grammar has no node for
 *     it (480 node types in `construct-probe.json`, none a macro), so it cannot be closed here.
 *   * `ROLLUP`, `varying`, `xor`, `EXEC`, `pat` are not functions at all; they are keywords the
 *     grammar hands to `invocation` (`GROUP BY ROLLUP(a,b)`, `character varying(20)`). They are a
 *     grammar-fidelity defect and labelling them external would hide it.
 *   * `is_valid` was in the first version of this list and was REMOVED by measurement. It is not a
 *     pgTAP function; the corpus calls it once, in `postgrest/test/spec/fixtures/schema.sql:1813`
 *     as `is_valid(input::isbn)` from the project's own wrapper `is_valid_isbn`. Its provider is
 *     unproven, so the name does not belong in a vocabulary whose whole content is provider
 *     attribution. Found by diffing the edges this change moves against the fixture-side bucket
 *     vocabulary (`validation/m14/fixtures/sql/residual-buckets.mts`), which had declined it.
 */
export const SQL_PROVIDED_FUNCTIONS = new Set<string>([
  // 102 names. `isempty` is PostgreSQL's range function and sits in the PostgreSQL group, not
  // pgTAP's `is_empty` — the two are one character apart and a different provider.
  // pgTAP — the PostgreSQL unit-testing extension. `boundary/internal/db/sqltest/` is a suite of
  // it: `select plan(8);` … `select * from finish();`.
  "plan", "finish", "collect_tap", "ok", "skip", "cmp_ok", "set_ne", "results_ne", "row_eq",
  "is_empty", "isnt_empty", "is_strict", "isnt_strict",
  "has_index", "hasnt_index", "has_function", "has_trigger", "has_view", "hasnt_view",
  "has_table", "hasnt_table", "has_column", "hasnt_column", "has_domain", "has_type",
  "col_not_null", "col_is_null", "col_is_pk", "col_has_default", "col_hasnt_default",
  "col_default_is", "col_type_is", "domain_type_is", "fk_ok", "trigger_is", "volatility_is",
  "throws_like",
  // PostgreSQL's own built-ins — the `SQL_BUILTINS` remit's first clause. `isempty` is HERE and not
  // with pgTAP's `is_empty`: it is PostgreSQL's range function (`isempty(anyrange)`), a different
  // spelling with a different provider, and the two are one character apart.
  "isempty", "family", "json_typeof", "json_to_recordset", "jsonb_to_recordset",
  "jsonb_array_length", "jsonb_object_keys", "jsonb_array_elements_text", "to_regprocedure",
  "convert_to", "convert_from", "regexp_split_to_array", "regexp_split_to_table",
  "current_schema", "xmlconcat2", "pow", "enum_first", "get_byte", "cosh",
  // uuid-ossp, beside the `uuid_generate_v4`/`uuid_generate_v1`/`uuid_nil` `SQL_BUILTINS` carries.
  "uuid_generate_v1mc",
  // DuckDB — the engine the corpus's `duckdb/` tree runs on.
  "read_parquet", "read_csv", "read_csv_auto", "len", "strlen", "strftime", "quantile_cont",
  "quantile_disc", "approx_quantile", "reservoir_quantile", "date_diff", "array_contains",
  "array_push_back", "array_pop_front", "list", "list_resize", "list_distinct", "list_transform",
  "list_position", "list_aggregate", "list_sum", "countif", "arg_min", "hash",
  "bitstring_agg", "lttb", "median", "min_by", "max_by", "product", "instr", "group_concat",
  // SQLite — its core functions plus the extensions its own source tree ships.
  "hex", "strdup", "randomblob", "sha1", "sha1b", "sha1_query", "sha3_query",
  "ieee754_from_int", "parse_create_index", "shell_prompt_test",
  // MSSQL's metadata function, and pg_cron's scheduling pair.
  "columnproperty", "schedule", "unschedule",
])

export const SQL_BUILTINS = new Set([
  // Provided by PostgreSQL or a stock EXTENSION rather than by this project.
  //
  // WHY THIS BLOCK EXISTS, measured 2026-09-27. Every name the analyzer
  // suppresses here is one a consumer of the graph could otherwise mistake for
  // a project function — and an AI agent reading `calls X->encode` has no way to
  // know `encode` is pgcrypto's. Classifying the whole unknown population on
  // ProxiCall put 48 edges / 3 names in this category (`encode` 30, `digest` 17,
  // `daterange` 1) and a further 122 edges / 42 names that were ALSO SQL-provided
  // but live in files the grammar cannot parse (`uuid_generate_v4` 16,
  // `gen_random_bytes` 12, `array_append`, `regexp_replace`, `regexp_matches`,
  // `has_function_privilege`). Only 11 edges are genuinely dangling project
  // references, so the raw "unknown" count was overwhelmingly this gap and not a
  // real dangling-reference problem.
  //
  // Extensions are included deliberately: uuid-ossp, pgcrypto and PostGIS ship
  // these functions as part of a normal PostgreSQL install, and a project that
  // calls them has no declaration for them anywhere.
  //
  // pgcrypto
  "encode", "decode", "digest", "hmac", "crypt", "gen_salt", "gen_random_bytes",
  "gen_random_uuid",   // uuid-ossp and friends
  "uuid_generate_v4", "uuid_generate_v1", "uuid_nil", "gen_random_uuid",
  // pgTAP / assertion helpers
  "has_function_privilege", "has_table_privilege", "has_schema_privilege",
  "has_column_privilege", "has_database_privilege", "has_type_privilege",
  "throws_ok", "lives_ok", "is", "isnt", "matches", "results_eq", "set_eq",
  // information_schema / catalogue accessors
  "pg_get_functiondef", "pg_get_viewdef", "pg_get_indexdef", "pg_get_constraintdef",
  "pg_get_triggerdef", "pg_get_expr", "pg_get_userbyid", "pg_get_viewdef",
  "pg_get_partkeydef", "pg_get_statisticsobjdef_columns", "pg_tablespace_location",
  "pg_relation_filenode", "pg_get_function_arguments", "pg_get_function_result",
  "obj_description", "col_description", "shobj_description", "col_description_schema",
  "pg_describe_object", "pg_identify_object", "pg_get_object_address", "pg_get_object_keywords",
  "has_any_column_privilege", "has_sequence_privilege", "pg_get_ruledef", "pg_get_triggerdef",
  "pg_stat_get_numscans", "aclexplode", "acldefault", "makeaclitem", "pg_backend_memory_contexts",
  "pg_get_function_identity_arguments", "format_type", "pg_typeof", "pg_table_is_visible",
  "pg_function_is_visible", "pg_opclass_is_visible", "pg_conversion_is_visible",
  "pg_collation_is_visible", "pg_ts_config_is_visible", "pg_statistics_obj_is_visible",
  "pg_total_relation_size", "pg_relation_size", "pg_table_size", "pg_indexes_size",
  "pg_database_size", "pg_size_pretty", "pg_column_size", "pg_size_bytes",
  "pg_encoding_to_char", "pg_char_to_encoding", "pg_advisory_lock", "pg_advisory_unlock",
  "pg_advisory_xact_lock", "pg_try_advisory_lock", "pg_notify", "pg_sleep",
  "pg_backend_pid", "pg_current_xact_id", "txid_current", "pg_export_snapshot",
  "pg_import_snapshot", "pg_cancel_backend", "pg_terminate_backend", "pg_reload_conf",
  "pg_stat_reset", "pg_is_in_recovery", "pg_last_wal_receive_lsn",
  "pg_current_wal_lsn", "pg_wal_lsn_diff", "pg_switch_wal", "pg_create_restore_point",
  "pg_replication_origin_advance", "pg_logical_emit_message",
  "pg_column_is_updatable", "pg_index_column_has_property", "pg_indexam_has_property",
  "pg_index_has_property", "pg_index_column_has_property", "pg_options_to_table",
  "pg_tablespace_databases", "pg_ls_dir", "pg_read_file", "pg_read_binary_file",
  "pg_stat_file", "pg_ls_logdir", "pg_ls_waldir", "pg_ls_tmpdir", "pg_ls_archive_statusdir",
  // string / pattern builtins the corpus leans on
  "regexp_replace", "regexp_match", "regexp_matches", "regexp_count", "regexp_instr",
  "regexp_like", "regexp_substr", "split_part", "string_to_array", "array_to_string",
  "array_position", "array_positions", "array_remove", "array_replace", "array_prepend",
  "array_append", "array_cat", "array_fill", "cardinality", "array_dims", "array_upper",
  "array_lower", "array_ndims", "array_length", "trim_array", "width_bucket",
  // range / multirange, which the corpus uses for exclusion constraints
  "daterange", "tsrange", "tstzrange", "int4range", "int8range", "numrange",
  "range_merge", "range_lower", "range_upper", "range_lower_inc", "range_upper_inc",
  "range_lower_inf", "range_upper_inf", "range_empty", "int4multirange", "datemultirange",
  "int8multirange", "nummultirange", "tsmultirange", "tstzmultirange",
  "range_contains", "range_contained_by", "range_overlaps", "range_adjacent",
  // PostGIS, which the extension corpus is full of
  "st_x", "st_y", "st_z", "st_m", "st_2d", "st_3d", "st_srid", "st_set_srid",
  "st_astext", "st_asbinary", "st_asgeojson", "st_geometrytype", "st_type",
  "st_geometryn", "st_numgeometries", "st_npoints", "st_nrings", "st_isempty",
  "st_isvalid", "st_isvalidreason", "st_issimple", "st_isclosed", "st_isring",
  "st_transform", "st_intersects", "st_contains", "st_within", "st_containsproperly",
  "st_covers", "st_coveredby", "st_overlaps", "st_crosses", "st_touches",
  "st_distance", "st_dwithin", "st_area", "st_perimeter", "st_length", "st_length2d",
  "st_buffer", "st_convexhull", "st_envelope", "st_centroid", "st_makeenvelope",
  "st_makepoint", "st_makeline", "st_geographyfromtext",
  "st_geometryfromtext", "st_geogfromtext", "st_geomfromtext", "st_point",
  "postgis_version", "postgis_full_version", "postgis_geos_version",
  "box2d", "box3d", "geometry", "geography", "box", "path", "polygon",
  // aggregate / window extras the corpus uses
  "percentile_cont", "percentile_disc", "mode", "rank", "dense_rank", "row_number",
  "ntile", "first_value", "last_value", "nth_value", "grouping", "corr", "covar_pop",
  "covar_samp", "regr_slope", "regr_intercept", "regr_r2", "regr_count", "regr_avgx", "regr_avgy",
  "bool_and", "bool_or", "every", "bit_and", "bit_or", "bit_xor", "json_agg", "json_object_agg",
  // statistical aggregates, which the corpus uses and this set was missing
  "stddev", "stddev_pop", "stddev_samp", "variance", "var_pop", "var_samp",
  "stddev_pop_zscore", // hosted-platform functions a project calls with no local declaration
  "jwt", "auth_uid", "current_user_id",
  "aggregate", // aggregate
  "any_value", "array_agg", "avg", "bit_and", "bit_or", "bool_and", "bool_or", "count",
  "every", "json_agg", "json_object_agg", "jsonb_agg", "jsonb_object_agg", "max", "min",
  "string_agg", "sum", "xmlagg",
  // window
  "cume_dist", "dense_rank", "first_value", "lag", "last_value", "lead", "nth_value",
  "ntile", "percent_rank", "percentile_cont", "percentile_disc", "rank", "row_number",
  // numeric / math
  "abs", "acos", "asin", "atan", "atan2", "cbrt", "ceil", "ceiling", "cos", "cot", "degrees",
  "div", "exp", "floor", "gcd", "lcm", "ln", "log", "log10", "mod", "pi", "power", "radians",
  "random", "round", "scale", "sign", "sin", "sqrt", "tan", "trunc", "width_bucket",
  // string
  "ascii", "btrim", "char_length", "character_length", "chr", "concat", "concat_ws",
  "format", "initcap", "left", "length", "lower", "lpad", "ltrim", "md5", "overlay",
  "position", "quote_ident", "quote_literal", "repeat", "replace", "reverse", "right",
  "rpad", "rtrim", "split_part", "starts_with", "strpos", "substr", "substring", "translate",
  "trim", "upper",
  // date / time
  "age", "clock_timestamp", "current_date", "current_time", "current_timestamp", "date",
  "date_bin", "date_part", "date_trunc", "datediff", "dateadd", "datetime", "extract",
  "getdate", "getutcdate", "interval", "isfinite", "justify_days", "justify_hours",
  "justify_interval", "localtime", "localtimestamp", "make_date", "make_interval",
  "make_time", "make_timestamp", "make_timestamptz", "now", "statement_timestamp",
  "sysdate", "timeofday", "to_char", "to_date", "to_number", "to_timestamp", "transaction_timestamp",
  // conditional / null
  "coalesce", "greatest", "ifnull", "iif", "least", "nullif", "nvl", "nvl2",
  // json
  "json_array_length", "json_build_array", "json_build_object", "json_each",
  "json_each_text", "json_extract", "json_object", "json_object_field",
  "json_object_keys", "json_populate_record", "json_query", "json_set", "json_strip_nulls",
  "json_type", "jsonb_array_elements", "jsonb_build_object", "jsonb_each", "jsonb_each_text",
  "jsonb_pretty", "jsonb_set", "jsonb_typeof", "row_to_json", "to_json", "to_jsonb",
  // array / set
  "array_fill", "array_length", "array_lower", "array_position", "array_to_string",
  "array_upper", "cardinality", "generate_series", "generate_subscripts", "unnest",
  "range_agg", "width_bucket",
  // system / session / type
  "coalesce", "current_setting", "format_type", "nextval", "pg_advisory_lock",
  "pg_backend_pid", "pg_cancel_backend", "pg_client_encoding", "pg_column_size",
  "pg_current_xact_id", "pg_terminate_backend", "pg_typeof", "pg_total_relation_size",
  "set_config", "setseed", "setval", "to_regclass", "txid_current", "version",
  "newid", "scope_identity", "dense_rank",
  // cast / conversion
  "cast", "convert", "convert_tz", "parse_ident", "try_cast", "try_convert", "try_parse_ident",
])

/**
 * The name-bearing leaves this grammar produces for an identifier: `identifier`
 * unquoted, `literal` for a QUOTED one — `CREATE TABLE t ("Id" int)` puts the
 * name in a `literal`, never an `identifier`, which is why every quoted column
 * was silently lost.
 *
 * `word` is deliberately NOT here. grammar.js declares `word: $ => $._identifier`,
 * which RENAMES that token to `identifier`; `word` is never itself a node type,
 * so listing it was a dead defensive branch (measured over 441 corpus files + a
 * 6-file dialect battery, 367 distinct node types, `word` among none of them).
 */
const identifierTypes = new Set(["identifier", "literal"])
const queryTypes = new Set(["select", "set_operation", "create_query", "subquery", "cte"])

/**
 * psql's file-include directives, and what the argument has to look like before
 * it is treated as a file on disk.
 *
 * WHY `imports` IS EMITTED AT ALL. This lane's spec recorded the opposite
 * decision — `script/m14/spec/sql-completeness.json` SQL-D* ruled that "the
 * analyzer emits no `imports`. SQL has no import statement", on the grounds that
 * the previous implementation scanned for `#import`/`@import` text the grammar
 * can never produce. That was true of the MECHANISM and false of the LANGUAGE,
 * and the measurement that separates them is the whole point of a ruling being
 * falsifiable:
 *
 *   psql meta-command nodes over the same 1,460-file corpus: 143
 *   of which `\ir`: 22, every one naming another .sql file, across 6 files
 *   include with a psql VARIABLE target (`:name`):  0
 *   include with no recognisable filename suffix:  0
 *
 * `\i file` and `\ir file` ARE imports: a file dependency, resolved by the psql
 * client before any SQL runs. `postgrest/test/io/fixtures/load.sql` includes six
 * sibling scripts this way, so the dependency graph of that fixture directory is
 * real and was invisible. `\ir` resolves relative to the INCLUDING script's own
 * directory and `\i` relative to psql's working directory, which is why the kind
 * is recorded on the edge rather than being flattened.
 *
 * The 121 other meta-commands (`\echo` 108, `\set` 8, `\gexec`, `\if`, `\endif`,
 * `\gset`, `\pset`) are NOT imports and are counted as such in
 * `ambiguity.psqlCommandsSkipped`, so a command shape added to the grammar later
 * shows up in a number rather than silently as nothing.
 */
const PSQL_INCLUDE_COMMANDS = new Set(["i", "ir"])
const PSQL_INCLUDE_SUFFIXES = [".sql", ".psql", ".dump"]

/**
 * Declarations PostgreSQL accepts `OR REPLACE` on, and nothing else.
 *
 * `CREATE OR REPLACE TABLE`, `... TYPE`, `... TRIGGER`, `... SCHEMA` and
 * `... INDEX` are syntax errors in PostgreSQL, so a replacement event cannot
 * exist for them and admitting them here would let any re-declared name be
 * published as an override. `CREATE OR REPLACE VIEW` and `... MATERIALIZED VIEW`
 * are legal and replace the existing definition.
 */
const REPLACEABLE_DECLARATIONS = new Set([
  "create_function",
  "create_procedure",
  "create_view",
  "create_materialized_view",
])

/**
 * The value-shape nodes that build a value rather than convert one.
 *
 * `ROW(1,2)::my_composite` is PostgreSQL's composite constructor — the cast IS a
 * call to that type's constructor — and `('a', 2)::pet` is the same thing written
 * as a bare parenthesised row. `x::my_enum`, `col::my_type` and
 * `nextval('s')::bigint` are CONVERSIONS of a value that already exists, and
 * publishing those as `instantiates` would assert an object was created where
 * none was.
 */
const CONSTRUCTOR_VALUE_NODES = new Set(["list", "array"])

/**
 * Reserved words that error recovery can re-emit as an UNQUOTED column name, and
 * which therefore cannot legally be one.
 *
 * The wired grammar cannot represent `CREATE TABLE c (LIKE p INCLUDING ALL)`, so
 * it parses the `LIKE p` pair as `column_definition name:(identifier "LIKE")
 * custom_type:(object_reference "p")` — and `processColumn` read that as a column
 * named `LIKE` of type `p`, with a fabricated `sqlType`. Measured corpus-wide: 6
 * phantom columns named `LIKE` in 2 files, each carrying the source table's name
 * as its type.
 *
 * `LIKE` is RESERVED in PostgreSQL ("reserved (can be function or type)", PostgreSQL 18 keyword
 * appendix, Table C.1) and in SQL:2016, so a column that really carries one must be quoted, and a
 * quoted name arrives as a `literal`, not an `identifier`. That is what makes this guard narrow
 * rather than a keyword sweep: `key`, `name`, `range`, `type` and `value` are all legal unquoted
 * column names in PostgreSQL and a broad keyword guard would delete real symbols, which is why the
 * one other phantom this lane has — `ALTER TABLE log ADD KEY useragent_id (useragent_id)`, which
 * the grammar reads as a column named `KEY` of type `useragent_id` — is NOT guarded here and is
 * reported instead. The tree cannot tell that shape from `ALTER TABLE t ADD key my_type`, which is
 * legal PostgreSQL, so a text guard would trade one wrong symbol for a missing one. One phantom
 * symbol corpus-wide is the cheaper of the two and is stated rather than hidden.
 *
 * ⚠ `INHERIT` WAS IN THIS SET AND IT WAS WRONG (SQL-D17, 2026-10-21). The comment above used to
 * claim "`INHERIT` in PostgreSQL" is reserved, and it is NOT: the same appendix says
 * `INHERIT | non-reserved`. `ALTER TABLE c ADD COLUMN inherit int;` is therefore LEGAL PostgreSQL,
 * and the guard was DELETING A REAL SYMBOL — and, worse, the `extends` rule that sat next to it
 * was reading the very same mis-parse, so a legal column named `inherit` produced a FABRICATED
 * `extends` edge naming the column's TYPE as a parent table (measured: `extends c -> int`).
 * `INHERIT` is therefore NO LONGER a reserved-name guard. It is now identified STRUCTURALLY, by
 * `isInheritanceClause`: the phantom is the mis-parse of a real `INHERIT` clause, and the tree
 * says so — an `add_column` with NO `ADD`/`COLUMN` keyword and no `keyword_no`. A column that
 * really carries the name `inherit` carries an explicit `ADD COLUMN`, so it is published.
 */
const RESERVED_AS_COLUMN_NAME = new Set(["like"])

/** ASCII letter or `_`, the first character of an unquoted SQL identifier. */
function isTagIdentStart(code: number): boolean {
  return (
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 95 // _
  )
}

/** ASCII letter, digit or `_`. */
function isTagIdentPart(code: number): boolean {
  return isTagIdentStart(code) || (code >= 48 && code <= 57)
}

/**
 * The dollar-quote delimiter at `at`: `$`, an optional bare identifier, `$`.
 * Returns its exact text, or null if there is no delimiter here.
 *
 * A character scan rather than `/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/`, which is
 * the same language with no regex engine: PostgreSQL's tag rule is
 * `$` + optional identifier + `$`, the identifier may not start with a digit,
 * and the closing `$` is mandatory. `$$` (length 2) and `$body$` are the two
 * shapes that occur; a lone `$` (a parameter placeholder, or a dollar inside a
 * string that the caller's quote tracking already skipped) returns null.
 */
function dollarTagAt(content: string, at: number): string | null {
  if (content.charCodeAt(at) !== 36 /* $ */) return null
  let i = at + 1
  if (i < content.length && isTagIdentStart(content.charCodeAt(i))) {
    i++
    while (i < content.length && isTagIdentPart(content.charCodeAt(i))) i++
  }
  if (i < content.length && content.charCodeAt(i) === 36) return content.slice(at, i + 1)
  return null
}

/**
 * Whether `text` opens with a `CONSTRAINT` keyword, tolerating leading
 * whitespace and one separating comma — the shape a recovered constraint
 * arrives in. Equivalent to `/^\s*,?\s*CONSTRAINT\s/i`, with the
 * case-insensitivity done by folding ASCII letters rather than a regex flag
 * and the whitespace run consumed explicitly.
 */
function opensWithConstraintKeyword(text: string): boolean {
  const KEYWORD = "CONSTRAINT"
  let i = 0
  const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11
  while (i < text.length && isSpace(text.charCodeAt(i))) i++
  if (text.charCodeAt(i) === 44 /* , */) {
    i++
    while (i < text.length && isSpace(text.charCodeAt(i))) i++
  }
  if (i + KEYWORD.length > text.length) return false
  for (let k = 0; k < KEYWORD.length; k++) {
    let c = text.charCodeAt(i + k)
    if (c >= 97 && c <= 122) c -= 32 // fold a-z to A-Z
    if (c !== KEYWORD.charCodeAt(k)) return false
  }
  return isSpace(text.charCodeAt(i + KEYWORD.length))
}

/**
 * How far gone a parse has to be before re-parsing the file statement by
 * statement is worth the second pass. The catastrophic shape is ONE top-level
 * ERROR spanning (almost) the whole file, which is what an unterminated
 * dollar-quote produces: measured on database/schema.sql, `program > ERROR
 * rows 1-10573` with 9,809 children, 13 `create_table` nodes in the entire tree
 * against 163 `CREATE TABLE` statements in the text.
 */
const RESYNC_ERROR_SPAN_RATIO = 0.6
const RESYNC_MIN_ERROR_NODES = 1

/**
 * The published name of a file's own `module` symbol: the BASENAME WITH ITS EXTENSION.
 *
 * WHY THIS EXISTS — the measurement that made the file a symbol. This lane sourced every
 * file-level fact (`GRANT … ON s`, `COMMENT ON t`, `DROP VIEW v`, a DML target, a call inside a
 * routine body) from the literal string `global`, on the reasoning that "the two ends cannot be two
 * symbols: SQL has no module". Nothing published `global`, so every one of those edges stored with
 * `source_symbol_id = NULL`, and an edge with no source is invisible to a reverse walk — `bb_graph`
 * on the very table the `GRANT` names reported no incoming edges. Measured at the store, production
 * `indexProjectParallel` over every git-tracked `.sql` file of five corpus repos (1,903 files,
 * 24,575 relationships, record `validation/m14/fixtures/sql/measurements/pass13-store-resolution-BEFORE.json`):
 *
 *   relationships with `source_symbol_id IS NULL`   2,994   of which `source_external = 'global'`  2,779
 *   of those 2,779, the TARGET resolved            2,356
 *
 * So 2,356 edges were fully described and attached at one end and unreachable at the other, which is
 * 9.6% of the whole stored population. That is the largest single resolution defect this lane has
 * measured, and `parseFile`-level instruments cannot see it at all: they report a target string and a
 * source string, never whether either bound to a row.
 *
 * WHY THE BASENAME WITH THE EXTENSION, which is bash's BD2 ruling adopted verbatim and the shape
 * PowerShell's PS1 took for the same defect:
 *   - it is DETERMINISTIC. An absolute path would also be unique, but it would put a machine path in
 *     every symbol name and in every index fingerprint derived from it. The corpus here holds 110
 *     files called `up.sql` and 110 called `down.sql`, so the basename alone is NOT unique — but
 *     uniqueness is not what the source end needs. The store resolves a source with an exact name
 *     match FIRST (`nameToSymbol.get(sourceName)`) over the symbols of the file being stored, so a
 *     file's own `module` symbol is always found, and the shared basename never gets the chance to
 *     be matched against another file.
 *   - the extension is KEPT because `001_initial.up.sql` and `001_initial.down.sql` are different
 *     files that a rollback pairs by name.
 *   - it cannot collide with a SQL identifier. An unquoted SQL name never contains `.`; a quoted one
 *     can (`"vault.secret"`), and a file named exactly `vault.secret` in the corpus root would be the
 *     only way to collide. Measured over the five repos: 1,903 files, 0 whose basename is a quoted
 *     identifier the same file also publishes.
 */
function fileModuleNameFor(filePath: string): string {
  const slash = filePath.lastIndexOf("/")
  const base = slash >= 0 ? filePath.slice(slash + 1) : filePath
  return base.length > 0 ? base : "migration.sql"
}

/**
 * A symbol's qualified name — ONE function, called by the publisher and by the edge retargeter.
 *
 * WHY IT IS EXTRACTED. `publishQualifiedNames` and `retargetContainmentEdges` must not be able to
 * disagree about the string: the whole mechanism is that an edge's `target_external` and a symbol's
 * `qualified_name` are compared for EQUALITY by the store's resolution pass 1
 * (`parallel-indexer.ts:3773`, `target_external = _res_qname.qualified_name` — the only exact match
 * it owns). Two spellings would produce the same defect this lane spent a pass removing, in the
 * other direction: a target no symbol publishes, so an edge that resolves to nothing. The
 * graphql lane's format mismatch was exactly this shape and cost it 84% of its `unresolved` column.
 *
 * The `Module` arm is the file itself, whose `ownerName` is unset; a module's qualified name is its
 * own name, and it is the one symbol whose qualified name is NOT distinct from its bare name.
 */
function qualifiedNameFor(file: string, name: string, ownerName: string | undefined, kind: ASTEngine.SymbolKind): string {
  return name === file && kind === ASTEngine.SymbolKind.Module ? file : `${file}::${ownerName ? `${ownerName}.${name}` : name}`
}

export class RealSqlAnalyzer implements ASTEngine.LanguageAnalyzer {
  public analyze(
    rootNode: Node,
    content: string,
    filePath: string,
  ): Omit<ASTEngine.ParseResult, "language" | "metadata"> & { metadata: Partial<ASTEngine.FileMetadata> } {
    // One index per parse. See the field comment on `treeIndexes` for the key, the measurement
    // that forced the index, and why the lifetime is stated here rather than left to the collector.
    this.treeIndexes = new WeakMap()
    // The file IS the unit of a SQL migration: `\i` loads it, psql runs it, and a database applies
    // it in order. So the file is a real owner, and this lane publishes it as a real symbol.
    const fileModuleName = fileModuleNameFor(filePath)
    const state: ParseState = {
      fileModuleName,
      nestedStatements: new Set<number>(),
      localCtes: new Set<string>(),
      symbols: [],
      relationships: [],
      imports: [],
      exports: [],
      relationshipKeys: new Set(),
      relationshipsByKey: new Map(),
      redeclared: new Map(),
      routineNames: new Set<string>(),
      includeKeys: new Set(),
      symbolKeys: new Set(),
      declarationKeys: new Set(),
      symbolNames: new Set(),
      idCounts: new Map(),
      patterns: new Set(),
      slice: IDENTITY,
      metadata: {
        linesOfCode: this.countLines(content),
        performanceScore: 100,
        architecturalInsights: [],
        detectedFrameworks: ["SQL"],
        patterns: [],
        complexity: 1,
        cyclomaticComplexity: 1,
      },
      ambiguity: {
        errorNodes: 0,
        unparseableRegions: 0,
        resyncStatements: 0,
        resyncDeclarations: 0,
        resyncSkipped: 0,
        keywordTargetsSuppressed: 0,
        recoveryCallsSuppressed: 0,
        sweepDeclarationsRecovered: 0,
        sweepStatementsDispatched: 0,
        builtinCallsSuppressed: 0,
        quotedIdentifiers: 0,
        constraintsRecoveredFromError: 0,
        executeLiterals: 0,
        executeRecovered: 0,
        executeSkipped: 0,
        psqlCommandsSkipped: 0,
        includeNonLiteral: 0,
        extensionImportsEmitted: 0,
        overridesEmitted: 0,
        overloadNotReplacementSkipped: 0,
        pgCatalogMarkedExternal: 0,
        providedFunctionCallsMarked: 0,
        instantiationsEmitted: 0,
        reservedNameSymbolsSuppressed: 0,
        /**
         * A `contains` edge DROPPED because its source and target bare NAMES were equal.
         *
         * The counter exists because the drop was SILENT — a legal column that shares its table's
         * name simply did not appear in the graph, and nothing said so. Measured over the whole
         * admitted population on 2026-10-21: **9 edges in 7 files**, every one of them a real
         * declaration the table did not own in the graph. The guard now tests the DECLARATION
         * IDENTITY where the call site has it, so these edges are published; the counter is what
         * would catch a case where the identity is not available and the name test still fires.
         */
        sameNameContainmentSuppressed: 0,
        indexOwnersAdopted: 0,
        indexOwnersExternalToFile: 0,
        unnamedIndexSkipped: 0,
        containmentRetargeted: 0,
        containmentRetargetSkipped: 0,
      },
    }

    this.collectParseErrors(rootNode, state)

    // Published FIRST, before any pass can emit an edge, because every file-level edge this pass
    // set sources from it and the store's own resolution reads this file's symbol list. `range` is
    // the whole file: there is no node that owns a fact about the file, because there is no node
    // ABOVE the statements — which is the whole reason this symbol exists.
    state.symbols.unshift({
      name: fileModuleName,
      kind: ASTEngine.SymbolKind.Module,
      range: this.range(rootNode, state),
      visibility: "public",
      metadata: { sqlSpecific: true, isMigration: true, scriptPath: filePath },
    })

    if (rootNode) this.processRoot(rootNode, state)

    // The second pass. Strictly additive: `declarationKeys` holds the absolute
    // start index of every declaration the main pass already emitted, so a
    // re-parsed slice can only contribute what was missing.
    const resync = this.resyncNeeded(rootNode, state)
    if (resync) this.runResync(content, state)

    // The third pass. Declarations handed to the database as a STRING rather
    // than written as source. See `scanExecuteLiterals` for why no grammar can
    // reach these and why this pass is text-based rather than tree-based.
    this.runExecuteScan(content, state)

    // The fourth pass, and it is the only one that MUTATES a symbol rather than
    // adding one. Adopts index symbols whose table was declared after them.
    this.adoptLateDeclaredIndexOwners(state)

    this.publishQualifiedNames(state)

    // The sixth pass. Rewrites `contains` TARGETS to the qualified name of the member, so the
    // store's exact-match resolution can bind them. See `retargetContainmentEdges`.
    this.retargetContainmentEdges(state)

    const tables = state.symbols.filter((s) => s.metadata?.type === "table")
    if (tables.length > 2) state.metadata.architecturalInsights!.push("Complex schema detected")
    if (state.patterns.has("Foreign Key Constraints")) {
      state.metadata.architecturalInsights!.push("Relational integrity enforced via Foreign Keys")
    }
    // Surface the external classification at the top level of metadata, next to
    // `ambiguity`, because that is what a consumer reads to decide whether an
    // unresolved edge is a fact about PostgreSQL or a gap in this project.
    if (state.externalTargets) (state.metadata as any).externalTargets = state.externalTargets
    state.metadata.patterns = [...state.patterns].sort()
    state.metadata.complexity = Math.max(1, state.metadata.cyclomaticComplexity ?? 1)
    ;(state.metadata as any).ambiguity = state.ambiguity

    return {
      symbols: state.symbols,
      relationships: state.relationships,
      imports: state.imports,
      exports: state.exports,
      metadata: state.metadata,
      errors: (state.metadata as any).errors ?? [],
    }
  }

  /**
   * Give an index symbol the owner its `contains` edge already names, when the
   * table was declared AFTER the index.
   *
   * `processIndex` attaches the owner when the table symbol already exists, which
   * covers `CREATE TABLE` then `CREATE INDEX`. The reverse order — a migration that
   * adds the index first, or a file where the table is recovered by the
   * declaration sweep or the EXECUTE-literal pass after the index was walked —
   * leaves the index with `ownerName: undefined` while `contains table -> index`
   * says otherwise. 70 containment edges over a 200-file corpus slice were in that
   * state before this pass, and `bb_graph`'s owner-cascade and `bb_impact`'s reverse
   * walk both read `ownerName`, so the member read as an orphan that happened to be
   * named in an edge.
   *
   * WHY IT IS A SEPARATE PASS AND NOT A LOOKAHEAD. Declaration order in a SQL file
   * is not the order the analyzer visits in: the root walk dispatches top-level
   * statements, the declaration sweep then re-walks the whole tree, and the resync
   * and EXECUTE-literal passes append afterwards. Any "is the table there yet"
   * question asked at `processIndex` time is answered about a partial file. A pass
   * at the end is a question about the finished one.
   *
   * IT ADDS NO EDGE AND NO SYMBOL. It writes four fields the symbol should have had
   * from the start, and counts what it did in `ambiguity.indexOwnersAdopted`, so a
   * file where the order was already right reports 0.
   */
    /**
   * CAUSE A — publish a `qualifiedName` that is an IDENTIFIER rather than a repeat of `name`.
   *
   * MEASURED before this existed. Over the whole admitted SQL population (1,962 files, 199 corpus
   * repos, production `parseFile`; record
   * `validation/m14/fixtures/sql/measurements/pass13-ambiguity-split-BEFORE.json`): 18,652 symbols
   * collapsed to 7,875 distinct `name`s, and the count of symbols whose `qualifiedName` DIFFERED
   * from their `name` was **0**. Every ambiguous target in that run therefore also had no
   * `qualifiedName` to disambiguate it — the brief's A symptom, 100% of the time.
   *
   * WHY THE FIELD WAS INERT, and it was not this lane's choice of names.
   * `src/ast/pool-worker.ts` derives the stored value as
   * `s.qualifiedName || s.metadata?.fqn || (s.scope ? \`${s.scope}.${s.name}\` : s.name)`.
   * This analyzer sets `ownerName` and never `scope`, so the third arm never fired and the derived
   * value was `name`. `metadata.fqn` is the arm that formula reads first after the analyzer's own
   * field, it is the field the C# family already writes (`real-csharp-analyzer.ts` `fqn: fullName`),
   * and fsharp took it for the same reason (`real-fsharp-analyzer.ts:138`). So this writes the one
   * field that is designed for the job rather than renaming anything.
   *
   * WHY THE FILE IS PART OF IT. `ownerName` alone is not an identifier for this language: SQL
   * collides overwhelmingly WITHIN a kind, and the corpus measurement names the offenders — 187
   * files declare a symbol called `id`, 104 declare `name`, 36 declare `changed_by`, every one of
   * them a `property` (a column). An `owner.name` qualified name would read `items.id` in
   * `001_init.sql` and `items.id` again in `002_orders.sql`, so the name that exists to make a
   * symbol addressable would still not address it. `search_path` is what resolves those in a live
   * database and a migration file is loaded as a unit, so the file is the outer scope SQL actually
   * has, and it goes in.
   *
   * `name` is untouched. The published name surface every consumer reads is exactly what it was,
   * which is why this needs no fixture change and no coordination with any other lane; the
   * relationship targets are untouched too, so no edge changes which row it names. What changes is
   * that `brain_symbol.qualified_name` now carries an identifier, and the store's pass-1 resolution
   * (`target_external = qualified_name`, the only EXACT match it owns) has something exact to match
   * for any edge that chooses to target it.
   *
   * NOT CLAIMED: this does not make an edge resolve that did not resolve. Resolution is the store's
   * name-keyed passes, measured in `store-resolution.mts`; a distinct qualified name is a
   * precondition for a name-keyed choice to be checkable, not a resolution itself.
   */
  private publishQualifiedNames(state: ParseState): void {
    const file = state.fileModuleName
    for (const s of state.symbols) {
      if (!s.name) continue
      const fqn = qualifiedNameFor(file, s.name, s.ownerName, s.kind)
      // BOTH FIELDS, and the second one is not redundant. `pool-worker.ts:930` derives the
      // stored value as `s.qualifiedName || s.metadata?.fqn || (s.scope ? … : s.name)`, so writing
      // `fqn` alone is enough FOR THE WORKER — and invisible everywhere else, because
      // `ASTEngine.parseFile` returns the analyzer's symbol objects unchanged and derives nothing.
      // Measured, `postgrest/test/io/fixtures/big_schema.sql`, same 1,054 symbols through both
      // production entry points:
      //
      //   pool-worker.parseFile   qualifiedName != name  1,053   metadata.fqn present  0
      //   ASTEngine.parseFile     qualifiedName != name      0   metadata.fqn present  1,054
      //
      // `ASTEngine.parseFile` is the entry point `script/m14/diagnose-incoming.mts` uses, so with
      // `fqn` alone that instrument reported "of those, NO distinct qualifiedName: 57 (100%)" for
      // this lane — a true statement about the field it read and a false statement about the
      // analyzer. `qualifiedName` is set as well so both entry points answer the same question the
      // same way; the two agree by construction because both are written from `fqn` here.
      s.qualifiedName = fqn
      s.metadata = { ...s.metadata, fqn }
    }
  }

  /**
   * Rewrites every `contains` edge's TARGET to the qualified name of its member.
   *
   * ## WHY THIS IS THE CHANGE AND NOT THE OTHER ONE
   *
   * `pass13-ambiguity-split-AFTER.json` measured `K3_qname` EQUAL to `K0_bare` on all six firing
   * types — 651/651, 2,512/2,512, 4,364/4,364 — for one reason: every symbol carried a qualified
   * name and no edge targeted one, so the identifier existed and nothing used it. The store's
   * resolution pass 1 (`parallel-indexer.ts:3773`) matches `target_external = qualified_name`, which
   * is the only EXACT match it owns; pass 2 needs the bare name to be unique in the project and pass 3
   * needs a dot. A bare member name meets none of the three in a migration corpus.
   *
   * `contains` is the ONE type where the qualified name is a fact rather than a guess, and that is
   * what makes this safe to do here and not on the other five:
   *
   *   - The member was declared INSIDE the owner, in THIS parse result. `createSymbol` pushes the
   *     member and emits `contains owner -> member` in the same walk. So the target's identity is
   *     derivable from this file alone — no guessing which file declares it.
   *   - `calls`, `uses` and `references` name something in ANOTHER file and the analyzer does not
   *     know which. Emitting a qualified name there would be inventing the file, which is the
   *     fabrication the M14 contract forbids and which the oracle counts as `unexplained`. Those
   *     targets stay bare, and the report says so.
   *
   * ## WHY IT IS SELF-VERIFYING
   *
   * The candidate is admitted only if it is in the set of qualified names THIS parse result
   * published. So the pass cannot introduce a target string no symbol publishes — the exact defect
   * the graphql lane shipped and had to revert. A candidate that fails the check is left bare and
   * counted in `containmentRetargetSkipped`, which is the falsifier: a non-zero value means the
   * edge's (owner, member) pair does not name a symbol this file publishes, and the number of
   * those is the cost.
   *
   * ## WHY THE SOURCE STAYS BARE
   *
   * Only the target is rewritten. The store resolves a relationship's SOURCE by exact name match
   * over the symbols of the file being stored (`nameToSymbol.get(sourceName)`), so a qualified
   * source would stop resolving — `store-resolution.mts` currently reads `src_unres: 200` on
   * `contains` and this pass must not make it worse. Containment survives on the target alone,
   * because the member's qualified name already contains the owner.
   *
   * ## WHAT IT DOES NOT CLAIM
   *
   * This does not make an edge resolve that did not resolve. Measured over the admitted corpus at
   * the 600-file population of `validation/m14/fixtures/sql/contains-fqn-probe.mts`:
   *
   *   contains edges                                   5,552
   *   target qualified name is a symbol this file published   5,552  (100.0%)
   *   bare name today: unique                          2,067  (37.2%)
   *   bare name today: ambiguous                       3,485  (62.8%)
   *   qualified names published by >1 symbol              195   <- the falsifier
   *   contains edges landing on such a name                 85   (1.5%)
   *
   * So the projected move is 62.8% of `contains` targets from "the reverse walk picks a winner by a
   * rule nobody chose" to an exact bind, with 85 edges still landing on a name that is not unique —
   * which is the residue `memberKind` already separates on the edge, and the honest limit of this
   * change.
   */
  private retargetContainmentEdges(state: ParseState): void {
    const published = new Set<string>()
    for (const s of state.symbols) {
      const fqn = typeof s.qualifiedName === "string" ? s.qualifiedName : s.metadata?.fqn
      if (typeof fqn === "string" && fqn.length > 0) published.add(fqn)
    }
    const file = state.fileModuleName
    for (const rel of state.relationships) {
      if (rel.type !== ASTEngine.RelationshipType.Contains) continue
      const owner = rel.source
      const member = rel.target
      if (!owner || !member) continue
      // The member is never the file's own Module symbol on a `contains` edge — `addRelationship`
      // drops `source === target` for this type, and the Module's own name is the file's. The kind
      // is passed as the member's own kind so the Module arm of `qualifiedNameFor` cannot fire on a
      // member that happens to share the file's basename.
      const candidate = qualifiedNameFor(file, member, owner, ASTEngine.SymbolKind.Property)
      if (!published.has(candidate)) {
        state.ambiguity.containmentRetargetSkipped++
        continue
      }
      rel.target = candidate
      rel.metadata = { ...rel.metadata, qualifiedTarget: true }
      state.ambiguity.containmentRetargeted++
    }
  }

  private adoptLateDeclaredIndexOwners(state: ParseState): void {
    for (const symbol of state.symbols) {
      // `index` is a TAG THIS ANALYZER WRITES (the CREATE INDEX arm above sets
      // `metadata.type: "index"` on the symbol it creates) and reads back here —
      // NOT a parse-tree node type. The pinned sql grammar declares no node by
      // that name: its index productions are create_index, alter_index,
      // drop_index, index_fields, index_hint and keyword_index. The grammar
      // audit's `X.type === "lit"` heuristic reads any `.type`-named binding
      // compared against a literal as a node-type reference, so this one is
      // WAIVED in validation/m14/grammar-audit-allowlist.json with the same
      // reason. Deleting the comparison is not the fix: it is what selects the
      // symbols whose owner is a table declared later in the file.
      if (symbol.metadata?.type !== "index") continue
      if (symbol.ownerName) continue
      const table = symbol.metadata.table
      if (typeof table !== "string" || table.length === 0) continue
      const owner = this.existingSymbol(table, ASTEngine.SymbolKind.Class, state)
      if (!owner) {
        // The table is not a symbol in THIS file — a migration that adds an index
        // to a table an earlier migration created, which is the ordinary shape in
        // a migration corpus. The edge `contains table -> index` is still true, so
        // the member must still say who owns it or the symbol and the edge
        // disagree; what it must not do is imply the owner is a resolvable symbol
        // here. `ownerExternalToFile` is that statement, and the counter is what a
        // consumer reads to tell "not adopted" from "cannot be adopted".
        symbol.ownerName = table
        symbol.ownerKind = ASTEngine.SymbolKind.Class
        symbol.parent = table
        symbol.metadata = { ...symbol.metadata, ownerExternalToFile: true }
        state.ambiguity.indexOwnersExternalToFile++
        continue
      }
      symbol.ownerName = owner.name
      symbol.ownerKind = owner.kind
      symbol.parent = owner.name
      symbol.parentId = `${owner.id}.${symbol.name}`
      symbol.metadata = { ...symbol.metadata, ownerDeclaredLater: true }
      state.ambiguity.indexOwnersAdopted++
    }
  }

  // ---------------------------------------------------------------- errors

  /**
   * ERROR and MISSING nodes, reported on the analyzer's own channel.
   *
   * The engine also reports tree errors, but every gate that calls
   * `analyzer.analyze` directly (the M14 fixture lane, the mutation harness, the
   * contract battery) sees only what the analyzer returns, and the previous
   * version returned `errors: []` unconditionally — a file it could not parse at
   * all read as a clean 0 symbols / 0 relationships / 0 errors. A `severity`
   * field is part of the ParseError contract and the indexer keys its
   * `hasSyntaxErrors` report off it, so these are warnings, not errors.
   */
  private collectParseErrors(rootNode: Node, state: ParseState): void {
    if (!rootNode || !rootNode.hasError) return
    const errors: ASTEngine.ParseError[] = []
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const current = stack.pop()!
      if (current.type === "ERROR" || current.isMissing) {
        state.ambiguity.errorNodes++
        if (current.type === "ERROR") state.ambiguity.unparseableRegions++
        if (errors.length < 50) {
          errors.push({
            message: current.type === "ERROR"
              ? "Unrecoverable syntax region: tree-sitter-sql could not parse this subtree. Extraction continued on a best-effort basis, so symbols and relationships inside this range may be missing."
              : `Missing ${current.type} token: the source is syntactically incomplete at this point. Extraction continued on a best-effort basis.`,
            range: this.range(current, state),
            severity: "warning",
          })
        }
      }
      for (let i = current.namedChildCount - 1; i >= 0; i--) {
        const child = current.namedChild(i)
        if (child) stack.push(child)
      }
    }
    ;(state.metadata as any).errors = errors
  }

  // ---------------------------------------------------------------- resync

  /** Is this parse damaged badly enough that a per-statement re-parse pays? */
  private resyncNeeded(rootNode: Node, state: ParseState): boolean {
    if (!rootNode || !rootNode.hasError) return false
    if (state.ambiguity.errorNodes < RESYNC_MIN_ERROR_NODES) return false
    // THE ROOT IS THE ERROR. When the whole parse collapses, the root node's own type is `ERROR`
    // and its named children are bare `keyword_*` / `identifier` leaves — so the child loop below
    // finds no ERROR child, this returns false, and the per-statement re-parse never runs. The
    // file then publishes nothing at all.
    //
    // Measured, minimal repro through `parseFile` (not `analyze`):
    //   one  dollar-quoted function -> 1 symbol  (`function:repro_c`), 0 error nodes
    //   two dollar-quoted functions -> 0 symbols, 0 relationships, 3 error nodes,
    //                                   and `ambiguity.resyncStatements === 0`
    // The grammar's `dollar_quote` node carries only the `$$` delimiter and not the body between
    // the delimiters, so with a second body every closing `$$` is left dangling and the parse
    // collapses to the root. That is a grammar property this analyzer cannot fix; what it CAN fix
    // is refusing to re-parse a file it already knows is damaged.
    //
    // The corpus figure that bounds the exposure, measured 2026-10-05 by
    // `validation/m14/fixtures/sql/root-error-census.mts` over the whole `.sql` corpus (1,893
    // files discovered, 1,885 parsed under the 512 KB cap, 19 repositories): 21 files have an
    // `ERROR` root and they carry 1,115 `CREATE <object>` heads — 1.11 % of files holding 22 % of
    // the corpus's declarations. So this branch is rare, and every file it fires on is a file
    // that was publishing nothing.
    if (rootNode.type === "ERROR") return true
    for (let i = 0; i < rootNode.namedChildCount; i++) {
      const child = rootNode.namedChild(i)
      if (child?.type !== "ERROR") continue
      const span = child.endIndex - child.startIndex
      if (span > 0 && span / Math.max(1, rootNode.endIndex - rootNode.startIndex) >= RESYNC_ERROR_SPAN_RATIO) {
        return true
      }
    }
    return false
  }

  /**
   * Re-parse the file one top-level statement at a time and extract from the
   * statements the whole-file parse could not reach.
   *
   * Why this is worth a second parse: the grammar requires a dollar-quoted body
   * to be `BEGIN … END` of parseable `statement`s, so ONE statement keyword it
   * does not know (RAISE, GET DIAGNOSTICS, …) leaves the closing tag
   * unconsumed and the parser absorbs the rest of the file into a single ERROR.
   * Measured over 441 files / 2,336 textual declarations: the whole-file parse
   * reaches 1,557 (66.65%); re-parsing per statement reaches 2,263 (96.88%).
   *
   * Offsets are translated back to FILE coordinates by `Slice`, so a symbol
   * recovered here carries the same 1-based lines and byte bounds as one the
   * main pass produced. Any failure degrades to the main pass alone, which is
   * exactly today's behaviour.
   */
  private runResync(content: string, state: ParseState): void {
    const slices = this.splitTopLevelStatements(content)
    if (slices.length === 0) return
    state.ambiguity.resyncStatements = slices.length

    let parser: any = null
    try {
      parser = this.acquireParser()
    } catch {
      state.ambiguity.resyncSkipped = slices.length
      return
    }
    if (!parser) {
      state.ambiguity.resyncSkipped = slices.length
      return
    }

    const savedSlice = state.slice
    try {
      for (const slice of slices) {
        let tree: any
        try {
          tree = parser.parse(slice.text)
        } catch {
          state.ambiguity.resyncSkipped++
          continue
        }
        if (!tree?.rootNode) {
          state.ambiguity.resyncSkipped++
          continue
        }
        const before = state.symbols.length
        state.slice = {
          byteOffset: slice.start,
          rowOffset: slice.row,
          columnOffset: slice.column,
        }
        this.processRoot(tree.rootNode, state)
        const recovered = state.symbols.length - before
        // Only count a statement that actually contributed something the main
        // pass did not already have; a re-parse that re-derives an existing
        // declaration is a no-op by construction (declarationKeys), so any
        // growth here is genuinely recovered.
        if (recovered > 0) state.ambiguity.resyncDeclarations += recovered
        state.slice = savedSlice
        tree.delete?.()
      }
    } catch {
      state.ambiguity.resyncSkipped++
    } finally {
      state.slice = savedSlice
    }
  }

  /**
   * `EXECUTE [IMMEDIATE] '<sql>'` literals, as re-parseable slices.
   *
   * WHY THIS PASS EXISTS, and why it is TEXT rather than tree.
   *
   * PostgreSQL migrations reach the database two ways: by writing DDL, or by
   * handing it over as a string inside a procedural body. Measured on the 387
   * PostgreSQL extension files this lane can parse within 400 KB
   * (/usr/share/postgresql/14/extension), the analyzer emits 2,172 symbols while
   * **1,326 further CREATE declarations sit inside `EXECUTE '...'` literals**,
   * across 78 files — INDEX 546, TABLE 312, SEQUENCE 234, SCHEMA 78, VIEW 78,
   * TRIGGER 78. That is a potential +61 % on the corpus, and it is invisible to
   * every tree-based pass, because the DDL is a string: a tree-sitter grammar
   * parses one language and cannot produce `statement` nodes for SQL that is
   * text inside a literal, at any amount of grammar work.
   *
   * The plpgsql grammar candidate (validation/m60/sql/v4-plpgsql-candidate.json)
   * was the attempt to reach them through the tree, and it is instructive: it
   * cut ProxiCall error nodes 36 % and added 9 % structure while leaving the
   * product output byte-identical, because parsing the body still leaves the DDL
   * inside a string. This pass reads the text instead, which is why it needs no
   * grammar change and works on the grammar that is actually wired.
   *
   * WHAT IS SKIPPED, and why each skip is necessary:
   *   - `--` and `/* *\/` comments, so `-- EXECUTE 'CREATE TABLE x'` in a
   *     comment is not a declaration. Measured on the corpus, comments carry
   *     real DDL text and this is the main false-positive risk.
   *   - `'...'` strings, so an `EXECUTE` inside another string is not matched,
   *     and so the matched literal's own text is not rescanned.
   *   - `"..."` and `` `...` `` quoted identifiers, for the same reason.
   * Dollar-quoted regions are deliberately NOT skipped: that is precisely where
   * these literals live.
   *
   * The returned text is the RAW between-the-quotes slice, with `''` left
   * intact. That is not laziness, it is what makes the offsets exact: `''` is a
   * valid escaped quote inside a SQL string, so the parser reads it correctly
   * as written, and the slice is a contiguous substring of the file, so
   * `slice.byteOffset` maps every recovered range back to its true absolute
   * position. Unescaping first would shorten the text and silently shift every
   * range after the first escaped quote.
   */
  private scanExecuteLiterals(content: string): { text: string; start: number }[] {
    const out: { text: string; start: number }[] = []
    let i = 0
    let lineComment = false
    let blockComment = false
    let quote: string | null = null
    let row = 0
    let lineStart = 0
    const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11
    const isWord = (c: number) => isTagIdentPart(c)
    /** A bare word at `at`, case-insensitive; returns its length or 0. */
    const wordAt = (at: number, word: string): number => {
      if (at + word.length > content.length) return 0
      for (let k = 0; k < word.length; k++) {
        let c = content.charCodeAt(at + k)
        if (c >= 97 && c <= 122) c -= 32
        if (c !== word.charCodeAt(k)) return 0
      }
      // must not be part of a longer identifier
      if (at > 0 && isWord(content.charCodeAt(at - 1))) return 0
      if (isWord(content.charCodeAt(at + word.length))) return 0
      return word.length
    }
    while (i < content.length) {
      const c = content[i]
      if (lineComment) {
        if (c === "\n") {
          lineComment = false
          row++
          lineStart = i + 1
        }
        i++
        continue
      }
      if (blockComment) {
        if (c === "*" && content[i + 1] === "/") {
          blockComment = false
          i += 2
          continue
        }
        if (c === "\n") {
          row++
          lineStart = i + 1
        }
        i++
        continue
      }
      if (quote) {
        if (c === quote) {
          // '' inside a '...' string is an escaped quote, not the end
          if (content[i + 1] === quote) {
            i += 2
            continue
          }
          quote = null
        }
        if (c === "\n") {
          row++
          lineStart = i + 1
        }
        i++
        continue
      }
      if (c === "-" && content[i + 1] === "-") {
        lineComment = true
        i += 2
        continue
      }
      if (c === "/" && content[i + 1] === "*") {
        blockComment = true
        i += 2
        continue
      }
      if (c === "'" || c === '"' || c === "`") {
        quote = c
        i++
        continue
      }
      if (isWord(content.charCodeAt(i))) {
        const len = wordAt(i, "EXECUTE")
        if (len) {
          let j = i + len
          while (j < content.length && isSpace(content.charCodeAt(j))) j++
          // EXECUTE IMMEDIATE '...'
          const imm = wordAt(j, "IMMEDIATE")
          if (imm) {
            j += imm
            while (j < content.length && isSpace(content.charCodeAt(j))) j++
          }
          if (content[j] === "'") {
            // find the closing quote, honouring '' escapes
            let k = j + 1
            let closed = false
            while (k < content.length) {
              if (content[k] === "'") {
                if (content[k + 1] === "'") {
                  k += 2
                  continue
                }
                closed = true
                break
              }
              if (content[k] === "\n") {
                row++
                lineStart = k + 1
              }
              k++
            }
            if (closed) {
              const text = content.slice(j + 1, k)
              // Only `start` is returned: the caller resolves the row/column
              // through `lineColumnAt`, which is the analyzer's single source of
              // truth for positions. Tracking a second position here would be a
              // second implementation of the same arithmetic.
              if (text.length > 0) out.push({ text, start: j + 1 })
              // continue after the literal so its own text is never rescanned
              i = k + 1
              continue
            }
          }
        }
      }
      if (c === "\n") {
        row++
        lineStart = i + 1
      }
      i++
    }
    void lineStart
    return out
  }

  /** 0-based row of an absolute offset. */
  private rowOf(content: string, offset: number): number {
    let row = 0
    for (let i = 0; i < offset && i < content.length; i++) {
      if (content[i] === "\n") row++
    }
    return row
  }

  /**
   * The EXECUTE-literal pass: re-parse each literal's contents as SQL and let
   * the ordinary extraction path run over it.
   *
   * Structurally identical to `runResync`, and for the same reasons: the same
   * parser, `state.slice` for absolute offsets, and `declarationKeys` making it
   * strictly additive. A declaration that the main pass or the resync already
   * emitted cannot be emitted again, so this pass can only add.
   */
  private runExecuteScan(content: string, state: ParseState): void {
    const literals = this.scanExecuteLiterals(content)
    if (literals.length === 0) return
    state.ambiguity.executeLiterals = literals.length

    let parser: any = null
    try {
      parser = this.acquireParser()
    } catch {
      state.ambiguity.executeSkipped = literals.length
      return
    }
    if (!parser) {
      state.ambiguity.executeSkipped = literals.length
      return
    }

    const savedSlice = state.slice
    try {
      for (const lit of literals) {
        let tree: any
        try {
          tree = parser.parse(lit.text)
        } catch {
          state.ambiguity.executeSkipped++
          continue
        }
        if (!tree?.rootNode) {
          state.ambiguity.executeSkipped++
          continue
        }
        const before = state.symbols.length
        const at = this.lineColumnAt(content, lit.start)
        state.slice = { byteOffset: lit.start, rowOffset: at.row, columnOffset: at.column }
        this.processRoot(tree.rootNode, state)
        state.ambiguity.executeRecovered += state.symbols.length - before
        state.slice = savedSlice
        tree.delete?.()
      }
    } catch {
      state.ambiguity.executeSkipped++
    } finally {
      state.slice = savedSlice
    }
  }

  /**
   * Hand the analyzer the grammar it should re-parse with.
   *
   * `analyze` is synchronous and `Language.load` is not, so the resync pass
   * cannot build its own parser on the first file it sees. The engine calls this
   * in `parseRaw` — it has already loaded the SQL grammar for the file it is
   * parsing — and any harness that drives the analyzer directly can do the same,
   * which is what keeps the resync visible to the fixture lane instead of
   * silently inert. Without a grammar the resync is skipped and counted in
   * `ambiguity.resyncSkipped`; the main pass is unaffected either way.
   */  public static setGrammar(language: any, ParserCtor?: any): void {
    if (!language) return
    RealSqlAnalyzer._language = language
    if (ParserCtor) (globalThis as any).__bbTreeSitterParser = ParserCtor
    RealSqlAnalyzer._parser = null
  }

  private static _language: any = null
  private static _parser: any = null
  private static _loading = false

  /** The parser is built lazily and reused: a file that parsed cleanly must not
   *  pay for a second parse, and a clean file never asks for one at all. */
  private acquireParser(): any {
    if (RealSqlAnalyzer._parser) return RealSqlAnalyzer._parser
    const language = RealSqlAnalyzer._language
    if (language) {
      const ParserCtor = (globalThis as any).__bbTreeSitterParser
      if (ParserCtor) {
        try {
          const parser = new ParserCtor()
          parser.setLanguage(language)
          RealSqlAnalyzer._parser = parser
          return parser
        } catch {
          return null
        }
      }
    }
    this.kickoffGrammarLoad()
    return null
  }

  /** One-shot async load, so a harness that never called `setGrammar` still gets
   *  the resync from the second SQL file onwards. */
  private kickoffGrammarLoad(): void {
    if (RealSqlAnalyzer._loading || RealSqlAnalyzer._language) return
    RealSqlAnalyzer._loading = true
    void (async () => {
      try {
        const wasm: any = await import("../util/wasm")
        const mod: any = await wasm.loadWebTreeSitter()
        const ParserCtor = mod?.Parser ?? mod?.default?.Parser ?? mod?.default
        const LanguageCtor = mod?.Language ?? mod?.default?.Language
        if (ParserCtor) (globalThis as any).__bbTreeSitterParser = ParserCtor
        if (!LanguageCtor) return
        const { readFileSync } = await import("node:fs")
        const bytes = new Uint8Array(readFileSync(wasm.resolveWasmAsset("tree-sitter-sql.wasm")))
        const grammar = await LanguageCtor.load(bytes)
        RealSqlAnalyzer.setGrammar(grammar)
      } catch {
        // The resync stays off; ambiguity.resyncSkipped records it.
      } finally {
        RealSqlAnalyzer._loading = false
      }
    })()
  }

  /**
   * Split a SQL file into top-level statements on `;`, honouring the four
   * contexts a `;` can appear in without ending a statement: a single-quoted
   * string, a double-quoted identifier, a `--`/`/* *\/` comment, and a
   * dollar-quoted string. The dollar-quote case is the one that matters — a
   * PL/pgSQL body is full of `;` and splitting inside it would hand the resync
   * a fragment that cannot parse.
   */
  private splitTopLevelStatements(content: string): { text: string; start: number; row: number; column: number }[] {
    const out: { text: string; start: number; row: number; column: number }[] = []
    let start = 0
    let i = 0
    let quote: string | null = null
    let lineComment = false
    let blockComment = false
    let dollar: string | null = null
    const origin = this.lineColumnAt(content, 0)

    const push = (endExclusive: number) => {
      const text = content.slice(start, endExclusive)
      if (text.trim().length === 0) return
      const at = this.lineColumnAt(content, start)
      out.push({ text, start, row: at.row, column: start === 0 ? origin.column + at.column : at.column })
    }

    while (i < content.length) {
      const c = content[i]
      if (lineComment) {
        if (c === "\n") lineComment = false
        i++
        continue
      }
      if (blockComment) {
        if (c === "*" && content[i + 1] === "/") {
          blockComment = false
          i += 2
          continue
        }
        i++
        continue
      }
      if (dollar) {
        if (content.startsWith(dollar, i)) {
          i += dollar.length
          dollar = null
          continue
        }
        i++
        continue
      }
      if (quote) {
        if (c === "\\") {
          i += 2
          continue
        }
        if (c === quote) {
          if (content[i + 1] === quote) {
            i += 2
            continue
          }
          quote = null
        }
        i++
        continue
      }
      if (c === "-" && content[i + 1] === "-") {
        lineComment = true
        i += 2
        continue
      }
      if (c === "/" && content[i + 1] === "*") {
        blockComment = true
        i += 2
        continue
      }
      if (c === "'" || c === '"' || c === "`") {
        quote = c
        i++
        continue
      }
      if (c === "$") {
        const tag = dollarTagAt(content, i)
        if (tag) {
          dollar = tag
          i += tag.length
          continue
        }
      }
      if (c === ";") {
        i++
        push(i)
        start = i
        continue
      }
      i++
    }
    if (start < content.length) push(content.length)
    return out
  }

  /** 0-based row and 0-based column of a byte offset. */
  private lineColumnAt(content: string, offset: number): { row: number; column: number } {
    let row = 0
    let lineStart = 0
    for (let i = 0; i < offset && i < content.length; i++) {
      if (content[i] === "\n") {
        row++
        lineStart = i + 1
      }
    }
    return { row, column: offset - lineStart }
  }

  // ---------------------------------------------------------------- walk

  private processRoot(node: Node, state: ParseState): void {
    const stack: Node[] = []
    for (let i = node.namedChildCount - 1; i >= 0; i--) {
      const child = node.namedChild(i)
      if (child) stack.push(child)
    }

    while (stack.length > 0) {
      const current = stack.pop()!
      if (current.type === "transaction" || current.type === "block") {
        this.addPattern(current.type === "transaction" ? "Transaction Management" : "Procedural Block", state)
        this.bumpComplexity(current, state)
        for (let i = current.namedChildCount - 1; i >= 0; i--) {
          const child = current.namedChild(i)
          if (child && (child.type === "statement" || child.type === "block" || child.type === "transaction")) stack.push(child)
        }
        continue
      }
      state.localCtes.clear()
      if (current.type === "statement") {
        for (const cte of this.descendants(current, "cte")) {
          const nm = this.firstIdentifier(cte, state)
          if (nm) state.localCtes.add(this.identifierName(nm, state))
        }
      }
      // Record the top-level statement in the sweep's own ledger BEFORE dispatching
      // it, so `sweepDeclarations` does not walk straight back into the node the
      // root walk is already handling. That set's comment has claimed this since it
      // was written — "records what this walk has already dispatched so a top-level
      // statement is not processed twice" — and it was doing exactly that for the
      // sweep while the root walk never wrote to it, so every top-level statement in
      // every file was processed twice. No edge doubled (`relationshipsByKey`
      // deduplicates) but the pass did, and so did every counter it touches: one
      // `ROW(1,2)::t` construction reported `instantiationsEmitted: 2`.
      if (current.type === "statement") state.nestedStatements.add(current.startIndex + state.slice.byteOffset)
      this.processStatement(current, state, null)
    }

    /**
     * The declarations the root walk cannot reach.
     *
     * `program` requires every top-level item to be a `statement`/`block`/
     * `transaction`, and error recovery routinely buries a declaration inside
     * one of those (a runaway dollar-quote puts every later `CREATE TABLE` under
     * the preceding function's body). Walking the whole tree for declaration
     * nodes finds those too: 1,644 of 2,336 corpus declarations against 1,557
     * for the root walk alone. `declarationKeys` keeps it from double-emitting.
     */
    this.sweepDeclarations(node, state)
  }

  /**
   * Every declaration node in the tree, at any depth, each emitted once.
   *
   * `program` requires every top-level item to be a `statement`/`block`/
   * `transaction`, and error recovery routinely buries a declaration inside one
   * of those: on the corpus's `database/schema.sql` a function whose body the
   * grammar could not fully parse swallows the rest of the file, and the 158
   * `CREATE TABLE` nodes after it end up NESTED INSIDE that function's
   * `function_body` — a declaration inside a declaration. Walking the whole tree
   * for declaration nodes finds them: 1,644 of 2,336 corpus declarations against
   * 1,557 for the root-children walk alone.
   *
   * The sweep DESCENDS THROUGH declarations rather than stopping at them, which
   * is the whole point: a `create_table` inside a `create_function` is reachable
   * only by passing through the function. The earlier version stopped at the first
   * declaration it met, so every such nested declaration stayed invisible — and
   * `business_profiles`, `business_rules`, `business_content` and
   * `business_locations` (the corpus's most-referenced tables) were among the
   * casualties, 117 edges in the unknown-symbol population of `probe/
   * unknown-symbols.mts`. `declarationKeys` keeps the walk from dispatching the
   * same node twice, and `createSymbol`'s identity check makes a re-dispatch
   * idempotent, so descending is safe and costs one redundant walk of a body.
   */
  private sweepDeclarations(node: Node, state: ParseState): void {
    const stack: Node[] = [node]
    while (stack.length > 0) {
      const current = stack.pop()!
      // A `statement` NESTED inside another statement — the SQL embedded in a
      // plpgsql body — contributes nothing to the graph without this.
      //
      // Measured: `DO $$ BEGIN SELECT count(*) FROM pg_policies; END $$;`
      // produced NO edges at all, while the same SELECT at top level produced
      // `uses global->pg_policies`. So before this, a plpgsql body contributed
      // SYMBOLS (via the declaration walk) but zero RELATIONSHIPS, which on a
      // corpus that wraps its DDL in `DO $$ … EXECUTE '…'; END $$;` is most of
      // the file. The re-entry is safe for the same reason the declaration
      // re-entry is: `relationshipsByKey` and `symbolKeys` make both passes
      // idempotent, and `nestedStatements` records what this walk has already
      // dispatched so a top-level statement is not processed twice.
      if (current.type === "statement" && !state.nestedStatements!.has(current.startIndex + state.slice.byteOffset)) {
        state.nestedStatements!.add(current.startIndex + state.slice.byteOffset)
        // A statement nested inside a `cte` sees that CTE's NAME as a local
        // binding, and the sweep was dispatching it with an EMPTY scope.
        //
        // `parseState.localCtes` is documented as holding the scope of the
        // statement and only the statement, and the main walk honours that because
        // `processRoot` populates it before dispatching. The sweep is a SEPARATE
        // walk with no such step, so it reached
        //
        //   WITH recent_users AS (...), named_users AS (SELECT u.id FROM recent_users u)
        //   SELECT ... FROM named_users
        //
        // and dispatched `named_users`'s body statement — whose only enclosing
        // `statement` ancestor is the top-level one — with both sets empty. The
        // CTE guard is `localCtes.has(leaf) || state.localCtes.has(leaf)`, so
        // `FROM recent_users u` was published as `uses global->recent_users`: a
        // table edge to a name no file declares and cannot declare, because the
        // CTE binds it. `named_users` in the outer SELECT was suppressed
        // correctly, so the file published exactly the one edge it should not
        // have.
        //
        // This is the single false positive the m12 differential has been
        // reporting against 84 hand-audited facts (precision 0.988,
        // `FP rel:Queries.sql:uses:global:recent_users`), recorded in this file's
        // Differential section as "left unnamed because re-deriving it requires
        // re-running the differential". It was this.
        //
        // The scope is RESTORED afterwards rather than left in place: the sweep
        // visits sibling statements, and the next one has its own CTEs.
        const saved = new Set(state.localCtes)
        state.localCtes = this.cteScope(current, state)
        this.processStatement(current, state, null)
        state.localCtes.clear()
        /**
         * This re-entry is the pass's OTHER job and it had no counter, so the pass reported
         * itself idle while it was working.
         *
         * `sweepDeclarationsRecovered` counts only a DECLARATION node nested inside another
         * DECLARATION node, and that population does not occur on this corpus — it reads 0 over
         * all 1,962 admitted files. Measured by ablation (`sweep-ablation.mts`, production
         * `parseFile` with `sweepDeclarations` replaced by a no-op on the prototype, `src/`
         * untouched): removing the pass loses **3,629 edges and 1,663 symbols**, 0 edges gained,
         * over **234 of 1,962 files** — and every lost edge the sample printed is `uses` from a
         * statement this branch is what reaches. On `proxicall/database/schema.sql` the
         * ablated result is missing the symbol `function trigger_business_inbox_grants_updated_at`,
         * which `processCalls` publishes for a callee reached only from inside a plpgsql body.
         *
         * So the pass was load-bearing and unmeasured: a counter that reads 0 on a pass that
         * publishes 3,629 edges is a counter naming the wrong job. This one names this job.
         */
        state.ambiguity.sweepStatementsDispatched++
        for (const name of saved) state.localCtes.add(name)
      }
      if (DECLARATION_NODES.has(current.type)) {
        if (this.markDeclaration(current, state)) {
          this.dispatchDeclaration(current, state, null)
          // The honest count of what the sweep bought over the main walk: a
          // declaration the root walk never reached, which is every declaration
          // that error recovery nested inside another declaration. Reported
          // rather than inferred, so the pre-sweep state is reconstructable from
          // the result and a regression here is catchable rather than silent.
          state.ambiguity.sweepDeclarationsRecovered++
        }
      }
      for (let i = current.namedChildCount - 1; i >= 0; i--) {
        const child = current.namedChild(i)
        if (child) stack.push(child)
      }
    }
  }

  private processStatement(node: Node, state: ParseState, owner: SqlSymbol | null): void {
    if (node.type === "statement") {
      /**
       * A `statement` is `seq(<query/declaration>, from, where, …)`: `from` and
       * the predicates are SIBLINGS of `select`, not children of it. So the
       * query is processed on the STATEMENT — passing the `select` child loses
       * every FROM relation, which is where the tables are.
       *
       * What was added is the second half: the previous version returned after
       * that one check, so a `statement` holding anything else was dropped
       * before it reached the switch, which made the `set_statement`,
       * `reset_statement` and `comment_statement` arms unreachable ("Session
       * Configuration" / "SQL Documentation" could never fire) and left
       * `merge` — whose rule is hidden, so it inlines into `statement` — with
       * no relationship at all.
       */
      const children = this.namedChildren(node)
      const isQueryPart = (c: Node) => queryTypes.has(c.type) || c.type === "from" || c.type === "cte"
      if (children.some(isQueryPart)) this.processQuery(node, state, owner)
      for (const child of children) {
        if (isQueryPart(child)) continue
        this.processStatement(child, state, owner)
      }
      return
    }

    if (DECLARATION_NODES.has(node.type)) {
      // A function CALL is not only a thing a query does. `DEFAULT public.f()`,
      // `CHECK (public.g(x))`, a generated column's expression and a policy's
      // `USING (public.is_admin())` are all `invocation` nodes in grammar-mandated
      // expression slots, and before this the only route into `processCalls` was
      // `processQuery`, so none of them produced an edge. Measured on the corpus:
      // `proxicall/database/archive/2026/20260129_pms_c1_3_rls_policies.sql` alone
      // holds 17 qualified invocations in policy expressions and emitted none of
      // them. That is a gap in reading the language, not a labelling question, so it
      // is closed here rather than declared.
      //
      // WHY IT IS SAFE TO CALL THIS ALONGSIDE `dispatchDeclaration`. The two paths
      // use the same source — the declaration's own name — and `addRelationship`
      // deduplicates on (type, source, target), so an invocation inside a function
      // body's `SELECT` is emitted once by `processQuery` and merges here. And the
      // guard is the same `invocation`-with-no-ERROR test `processCalls` already
      // applies, so a damaged expression contributes nothing rather than a guess.
      const declaredName = this.declarationOwner(node, state)
      this.processCalls(node, declaredName, state)
      // `markDeclaration` is the guard, and it was being CALLED and IGNORED here.
      // The sweep walks every declaration in the tree, including the ones the root
      // walk already dispatched, so `dispatchDeclaration` ran twice for every
      // top-level declaration: once from `processRoot` and once from
      // `sweepDeclarations` re-entering the same top-level `statement`. Nothing in
      // the graph doubled, because `symbolKeys`/`relationshipsByKey` deduplicate —
      // but the WORK doubled and, once the counters existed, so did the honesty
      // numbers: a single `CREATE TABLE … (LIKE s)` reported
      // `reservedNameSymbolsSuppressed: 2` and a single
      // `CREATE OR REPLACE FUNCTION f` pair reported `overridesEmitted: 3`, all
      // three from the same one edge. An ambiguity counter that reports three of
      // something that happened once is the exact failure the honesty contract
      // exists to prevent, so the guard is now load-bearing.
      if (this.markDeclaration(node, state)) this.dispatchDeclaration(node, state, owner)
      return
    }

    switch (node.type) {
      case "alter_table":
        this.addPattern("Schema Evolution (ALTER)", state)
        this.recordTableTarget(node, "uses", "alter", state)
        // An `ALTER TABLE` can CALL a function, in a grammar-mandated expression slot:
        // `ALTER TABLE t ALTER COLUMN c SET DEFAULT app.f()` is the shape, and
        // `hasura-engine/server/src-rsr/migrations/41_to_42.sql` writes it five times in one
        // file (`SET DEFAULT hdb_catalog.gen_hasura_uuid()`).
        //
        // It produced no edge, because the only two routes into `processCalls` were `processQuery`
        // and `DECLARATION_NODES`, and an `alter_table` is neither — it is not a query and it
        // declares nothing. `processAlterTable` cannot cover it either: it returns early when the
        // statement adds no column, which is exactly the shape here. Settled by
        // `validation/m14/fixtures/sql/pass3-invocation-why.mts`, which classifies every qualified
        // invocation on the corpus tree that carries no `calls` edge: 742 on the tree, 449 emitted,
        // 53 suppressed by the keyword/builtin guard, 240 not emitted — **224 inside an error
        // subtree** (a grammar bound, not a lane defect), 2 inside a `plpgsql_block`, and **14 here**,
        // the only bucket that is a candidate lane defect. This closes that bucket.
        //
        // Sourced to the ALTERED TABLE rather than to the file's `module` symbol, because
        // the table is a published symbol and the file is a fallback for a statement that
        // names no table — so this is also an edge the reverse walk can arrive at. The
        // fallback is the file's own symbol only when the statement names no table.
        //
        // New type, new source: no existing edge changes, because `addRelationship` keys on
        // (type, source, target) and nothing emitted `calls` from a table name before.
        this.processCalls(node, this.referenceLeaf(this.directChild(node, "object_reference"), state) ?? state.fileModuleName, state)
        this.processAlterTable(node, state)
        return
      case "drop_table":
      case "drop_view":
      case "drop_index":
      case "drop_type":
      case "drop_schema":
      case "drop_sequence":
      case "drop_column":
      case "drop_constraint":
      case "drop_function":
      case "drop_policy":
        this.addPattern("Schema Evolution (DROP)", state)
        this.recordTableTarget(node, "uses", "drop", state)
        return
      case "do_statement":
        // `processDo` is DISPATCHED FROM HERE, and until pass 3 it was not dispatched from here at
        // all: its only caller sat in `dispatchDeclaration`, which runs for `DECLARATION_NODES` only,
        // and `do_statement` is not a declaration — it declares nothing. So `processDo` was
        // unreachable dead code, and the source said otherwise: the method exists, its body is
        // three real calls, and a source-derivation count of "which relationship types can this
        // analyzer construct" would have counted it. This is the exact failure the ontology
        // workstream was opened for, in this lane's own analyzer.
        //
        // Measured consequence, per statement rather than per corpus: `DO $$ BEGIN PERFORM f(1);
        // END $$;` published NO `calls` edge, and `DO $$ BEGIN SELECT id FROM t; END $$;` published
        // no `Anonymous Procedural Block` pattern — its `uses` edge came from the sweep dispatching
        // a nested `statement`, which is a different code path reaching a different conclusion about
        // the same file. Both were verified on single-statement fixtures rather than inferred.
        //
        // `processDo` also calls `processQueryDependencies`, which is what a DO block's own
        // top-level reads were missing; the sweep only recovers statements nested INSIDE it.
        this.processDo(node, state)
        return
      case "insert":
        this.recordDml(node, "insert", state)
        return
      case "update":
        this.recordDml(node, "update", state)
        return
      case "delete":
        this.recordDml(node, "delete", state)
        return
      case "select":
      case "set_operation":
      case "cte":
      case "create_query":
      case "subquery":
        this.processQuery(node, state, owner)
        return
      case "set_statement":
      case "reset_statement":
        this.addPattern("Session Configuration", state)
        return
      case "comment_statement":
        this.processComment(node, state)
        return
      case "grant_statement":
      case "revoke_statement":
        this.processGrant(node, state, node.type === "grant_statement" ? "grant" : "revoke")
        return
      case "transaction":
      case "block":
        this.addPattern("Transaction Management", state)
        this.bumpComplexity(node, state)
        return
      // No `merge` / `truncate` / `copy` arms: those grammar rules are HIDDEN
      // (`_merge_statement`, `_truncate_statement`, `_copy_statement`), so the
      // keywords and references inline into `statement` and a node of those
      // types can never exist. Measured over the corpus and the dialect battery.
      // The `keyword_*` arms below are the only real routes.
      case "keyword_merge":
        this.processInlineMerge(node, state)
        return
      case "keyword_truncate":
        this.processInlineTruncate(node, state)
        return
      case "keyword_copy":
        this.processInlineCopy(node, state)
        return
      case "returning":
        this.processReturning(node, state)
        return
      case "psql_meta_command":
        this.processPsqlMetaCommand(node, state)
        return
      default:
        return
    }
  }

  /** Record that this declaration node has been dispatched, so neither the main
   *  walk nor the sweep can emit it twice, and so the sweep can report how much
   *  it contributed that the main walk could not reach.
   *
   *  THE KEY IS IN FILE COORDINATES, and that is load-bearing rather than
   *  cosmetic. `node.startIndex` is relative to the PARSE that produced the node,
   *  and three of this analyzer's passes produce nodes from a re-parsed SLICE: the
   *  main walk parses the whole file (so its offsets are already file offsets),
   *  the resync pass parses one statement at a time, and the EXECUTE-literal pass
   *  parses the text between a literal's quotes. Keyed on the raw `startIndex`,
   *  a declaration inside an EXECUTE literal collided with whatever the main pass
   *  had already seen at the same SLICE-LOCAL offset, and was silently dropped.
   *  `state.slice.byteOffset` maps a slice node back to its true position — the
   *  raw literal is handed to the parser with its `''` escapes intact precisely so
   *  it stays a contiguous substring of the file and that mapping holds — so the
   *  file coordinate is both correct and unique.
   *
   *  This was invisible while `processStatement` called `markDeclaration` and then
   *  dispatched regardless of the answer: the redundant dispatch is what was
   *  masking the collision. Making the guard load-bearing (`if (markDeclaration(…))`)
   *  and correct are the same piece of work, and `validation/m14/fixtures/sql/
   *  sqld11` is what caught it — its `quoted_name` table lives inside an EXECUTE
   *  literal and vanished the moment the guard started meaning what it says. */
  /**
 * The name a declaration's own invocations belong to.
 *
 * A function call inside a `CREATE FUNCTION` body is a call BY that function; one
 * inside a table's column `DEFAULT` is a call BY that table. `global` is the
 * analyzer's synthetic owner and is only correct where there is no declaration to
 * attribute to — which is why the anonymous-statement path uses it and this does
 * not.
 */
private declarationOwner(node: Node, state: ParseState): string {
    const object = this.directChild(node, "object_reference")
    const nameNode = object ? this.referenceNameNode(object) : this.firstIdentifier(node)
    if (!nameNode) return state.fileModuleName
    return this.identifierName(nameNode, state) || state.fileModuleName
}

private markDeclaration(node: Node, state: ParseState): boolean {
    const key = `${node.startIndex + state.slice.byteOffset}:${node.type}`
    if (state.declarationKeys.has(key)) return false
    state.declarationKeys.add(key)
    return true
  }

  private dispatchDeclaration(node: Node, state: ParseState, owner: SqlSymbol | null): void {
    if (REPLACEABLE_DECLARATIONS.has(node.type)) this.recordReplacement(node, state)
    switch (node.type) {
      case "create_table":
        this.processTable(node, state)
        return
      case "create_view":
      case "create_materialized_view":
        this.processView(node, state)
        return
      case "create_index":
        this.processIndex(node, state)
        return
      case "create_function":
        this.processFunction(node, state)
        return
      case "create_procedure":
        this.processProcedure(node, state)
        return
      case "create_trigger":
        this.processTrigger(node, state)
        return
      case "create_type":
        this.processType(node, state)
        return
      case "create_schema":
        this.processNamedContainer(node, ASTEngine.SymbolKind.Namespace, "schema", state)
        return
      case "create_sequence":
        this.processNamedContainer(node, ASTEngine.SymbolKind.Constant, "sequence", state)
        return
      case "create_role":
        this.processNamedContainer(node, ASTEngine.SymbolKind.Namespace, "role", state)
        return
      case "create_extension":
        this.processExtension(node, state)
        return
      case "create_database":
        this.processDatabase(node, state)
        return
      case "create_policy":
        this.processPolicy(node, state)
        return
      case "do_statement":
        this.processDo(node, state)
        return
      default:
        return
    }
  }

  /**
   * `CREATE OR REPLACE FUNCTION f` when this file ALREADY declared `f` of the
   * same kind: the second declaration replaces the first.
   *
   * The scope is exactly that, and each clause of it is a measured boundary:
   *
   *   - SAME FILE only. 666 OR REPLACE declarations exist over the 1,460-file
   *     census and all but a handful replace a declaration made in a DIFFERENT
   *     file — a migration chain re-declaring what the previous migration
   *     declared. A per-file analyzer cannot see those, so this emits for the 15
   *     events it can and declares the rest rather than pretending to them.
   *   - SAME KIND only. Keyed on the name alone, `CREATE FUNCTION
   *     hdb_catalog.f()` at line 7 and `CREATE TRIGGER f` at line 25 of Hasura's
   *     `10_to_11.sql` counted as a redefinition; they are two different objects
   *     that happen to share a name, and the probe that produced that number is
   *     the same shape-versus-role error this lane has now hit three times.
   *   - `OR REPLACE` REQUIRED on the later declaration. Measured 20 same-kind
   *     re-declarations carry no `OR REPLACE` and PostgreSQL rejects those
   *     outright ("relation already exists"), so calling them overrides would
   *     assert a replacement the language does not perform.
   *
   * The SOURCE is the file's own `module` symbol, this lane's spelling for a file-level fact
   * about a named object (`uses <file>->t` for a DML target, `references <file>->t` for
   * `GRANT … ON t`). It was the literal `global` until the file became a symbol; see
   * `fileModuleNameFor` for the measurement. The source and the target cannot be the same
   * object: SQL replacement is same-name, so any source/target pair would collapse to a
   * self-loop `overrides f->f` that tells a graph consumer nothing about which
   * declaration replaced which. The lines that do distinguish them ride in
   * metadata instead, which is where a consumer can read them.
   */
  private recordReplacement(node: Node, state: ParseState): void {
    const object = this.firstDescendant(node, "object_reference")
    const nameNode = object ? this.referenceNameNode(object) : this.firstIdentifier(node)
    if (!nameNode) return
    const name = this.identifierName(nameNode, state)
    // KEYED ON NAME **AND KIND**. It was keyed on the name alone, and
    // `state.redeclared`'s own field comment claimed the caller "has established
    // that both declarations are the same KIND" — which nothing did. Two DIFFERENT
    // objects that share a name therefore collided: pass 1's own construct probe
    // measured 15 same-kind OR REPLACE redeclarations against the analyzer's 22
    // emitted `overrides` edges, and the 7-edge gap was exactly this. The field
    // comment was right about the failure and wrong about where it was enforced.
    //
    // AND ON THE ARGUMENT TYPES, for a routine. See `redeclared` for the gate
    // measurement that forced it: 14 `overrides` edges, 0 resolved, 14 ambiguous,
    // where the declaration count a target matched was exactly the overload count.
    const nameKey = `${node.type}:${name}`
    const key = `${nameKey}${this.routineSignature(node, state)}`
    const line = node.startPosition.row + state.slice.rowOffset + 1
    const replaces = this.directChild(node, "keyword_replace") !== null
    if (!replaces) {
      // Not a replacement, but the first declaration of this name is still worth
      // recording: a LATER `CREATE OR REPLACE` of the same name replaces THIS one.
      if (!state.redeclared.has(key)) state.redeclared.set(key, line)
      state.routineNames.add(nameKey)
      return
    }
    const prior = state.redeclared.get(key)
    if (prior === undefined) {
      // A NEW SIGNATURE UNDER A NAME THIS FILE ALREADY DECLARES IS AN OVERLOAD,
      // NOT A REPLACEMENT. PostgreSQL keys a routine on (schema, name, input
      // argument types), so this declaration adds a second function and replaces
      // nothing. Counted rather than silently dropped, so the suppression is a
      // number a reader can check instead of an edge that merely is not there.
      if (state.routineNames.has(nameKey)) state.ambiguity.overloadNotReplacementSkipped++
      state.redeclared.set(key, line)
      state.routineNames.add(nameKey)
      return
    }
    this.addRelationship(ASTEngine.RelationshipType.Overrides, state.fileModuleName, name, state, {
      orReplace: true,
      redefinition: true,
      scope: "file",
      priorLine: prior,
      replacementLine: line,
    })
    state.redeclared.set(key, line)
    state.routineNames.add(nameKey)
    state.ambiguity.overridesEmitted++
  }

  /**
   * The argument-type list that makes a ROUTINE's identity, as a key suffix.
   *
   * PostgreSQL does not identify a function by its name. `CREATE OR REPLACE
   * FUNCTION f(a int)` and `CREATE OR REPLACE FUNCTION f(a int, b int)` are two
   * functions that coexist, which is why `\df f` prints two rows — so an
   * `overrides` edge between them asserts a replacement the language never
   * performs. Only the INPUT types participate: `RETURNS TABLE (…)` declares OUT
   * parameters and is not part of the call signature.
   *
   * Returns `""` for every non-routine kind. A VIEW has no arguments and no
   * overloading, so `CREATE OR REPLACE VIEW v` twice really is one object
   * replacing itself, and the key stays name-only exactly as before.
   *
   * The types are lowercased and comma-joined so a spelling difference that
   * PostgreSQL does not distinguish (`INTEGER` / `integer`) cannot split one
   * identity into two keys.
   */
  private routineSignature(node: Node, state: ParseState): string {
    if (node.type !== "create_function" && node.type !== "create_procedure") return ""
    const args = this.directChild(node, "function_arguments")
    if (!args) return "()"
    const types: string[] = []
    for (const argument of this.namedChildren(args)) {
      if (argument.type !== "function_argument") continue
      const param = this.functionArgument(argument, state)
      // An `out` parameter is not part of the call signature — it is part of the
      // RESULT, and the CREATE FUNCTION reference says so in as many words: two
      // functions are the same if they share "the same names and INPUT argument
      // types, ignoring any OUT parameters".
      if (param?.direction === "out") continue
      types.push(this.argumentTypeText(argument, state).toLowerCase())
    }
    return `(${types.join(",")})`
  }

  /**
   * One parameter's declared type, read even when the parameter has NO NAME.
   *
   * WHY THIS IS NOT `functionArgument(...).type`. A PostgreSQL parameter may be
   * written without a name — `CREATE FUNCTION f(integer, text)` is legal and is
   * the form the corpus's own overloads use. `functionArgument` looks for the
   * parameter's name first and returns `null` when there is none, so reading the
   * type through it collapsed every unnamed parameter to the empty string: the
   * 60-file incoming-gate population's remaining `overrides` edges after the
   * first signature fix were `overloaded_unnamed_param` (5 declarations),
   * `overloaded_unnamed_json_jsonb_param` (3), `color` (2) and `isodate` (2) —
   * every one of them a set of unnamed-parameter overloads whose types the key
   * could not see.
   *
   * The discriminator is CHILD ORDER, not a search, and that is the pinned
   * grammar's own layout: the mode keyword (if any) comes first, then the
   * parameter NAME if it has one, then the type. `firstIdentifier` cannot be used
   * to find the name, because an unnamed `object_reference` type such as
   * `my_type` contains an `identifier` descendant of its own and would be
   * mistaken for the parameter's name — the same shape-versus-role error that
   * produced the fabricated FK on every custom-typed column (SQL-D1).
   *
   * The `array_size_definition` suffix is KEPT: PostgreSQL treats `integer[]` and
   * `integer` as different input argument types, so dropping the `[]` would merge
   * two distinct routines.
   */
  private argumentTypeText(argument: Node, state: ParseState): string {
    // A user-defined type is a FIELD the grammar sets, so this arm is a parse fact
    // rather than a guess about spelling.
    const custom = argument.childForFieldName?.("custom_type")
    if (custom) {
      const sized = this.namedChildren(argument).some((c) => c.type === "array_size_definition")
      return `${this.referenceText(custom, state)}${sized ? "[]" : ""}`
    }
    const children = this.namedChildren(argument)
    let i = 0
    while (i < children.length && MODE_KEYWORD_TYPES.has(children[i].type)) i++
    // A named parameter: the name is the first child after the mode keyword, and
    // everything after it up to DEFAULT/`=` is the type.
    if (children[i]?.type === "identifier") {
      return this.spanAfter(argument, children[i], (c) => c.type === "keyword_default" || c.type === "literal")
    }
    // UNNAMED: there is no name, so the remaining children ARE the type. Joined
    // with a space so `double precision` and `integer []` keep a stable spelling.
    const parts: string[] = []
    for (; i < children.length; i++) {
      const t = children[i].text.trim()
      if (t.length > 0) parts.push(t)
    }
    return parts.join(" ")
  }

  // ---------------------------------------------------------------- tables

  private processTable(node: Node, state: ParseState): void {
    const object = this.directChild(node, "object_reference")
    const nameNode = object ? this.referenceNameNode(object) : this.firstIdentifier(node)
    if (!nameNode) return
    const table = this.createSymbol(
      this.identifierName(nameNode, state),
      ASTEngine.SymbolKind.Class,
      nameNode,
      null,
      state,
      {
        type: "table",
        isSchemaEntity: true,
        qualifiedName: object ? this.referenceText(object, state) : this.identifierName(nameNode, state),
      },
    )

    /**
     * THE INHERITANCE CLAUSE AS A REAL NODE — `CREATE TABLE child ( ... ) INHERITS ( parent )`.
     *
     * The wired grammar has NO production for this clause, so the words were lexed as identifiers
     * and the clause ERROR-recovered: the parent's name did not survive the parse, and no edge could
     * name it. The R2 grammar patch adds an `inherit_clause` node holding the parent list, and THIS
     * is where it is read — so the `extends` edge exists only when the construct REACHES the
     * analyzer as a REAL NODE, which is the verification the ruling owes.
     *
     * The mis-parse fallback for the wired grammar is NOT here: the CREATE TABLE form has no
     * recoverable shape at all (the parent name is gone), which is exactly why this path was
     * needed. The ALTER TABLE form's mis-parse is still read, in `processAlterTable`, because the
     * wired grammar's mis-parse DOES keep the parent's name.
     */
    const childOwner = state.symbols.find((s) => s.name === table.name && s.metadata?.type === "table")
    for (const clause of this.namedChildren(node).filter((c) => c.type === "inherit_clause")) {
      const parents = this.namedChildren(clause)
        .filter((c) => c.type === "object_reference")
        .map((c) => this.identifierName(this.referenceNameNode(c) ?? c, state))
        .filter((n) => n.length > 0)
      if (!childOwner) continue
      for (const parent of parents) {
        this.addRelationship(ASTEngine.RelationshipType.Extends, table.name, parent, state, {
          clause: "inherits",
          evidenceClass: "structural",
        }, this.range(clause, state).startLine)
      }
    }

    const definitions = this.directChild(node, "column_definitions")
    if (definitions) {
      for (const column of this.namedChildren(definitions)) {
        if (column.type === "column_definition") this.processColumn(column, table, state)
      }
      const tableConstraints = this.directChild(definitions, "constraints")
      if (tableConstraints) {
        for (const child of this.namedChildren(tableConstraints)) {
          if (child.type === "constraint") {
            this.processConstraint(child, table, state)
          } else {
            // A named `CONSTRAINT <n> UNIQUE|FOREIGN KEY` used to arrive here as
            // an ERROR holding `CONSTRAINT <n> FOREIGN`, with the rest re-parsed
            // as a nameless `constraint`. The name is still in the tree, so
            // recover it and mark the symbol as recovered rather than dropping it.
            const recovered = this.recoverNamedConstraint(child)
            if (recovered) this.processConstraint(recovered, table, state)
          }
        }
      }
    }

    this.addPattern("Tables", state)
  }

  /**
   * Is this column name a reserved word that error recovery re-emitted?
   *
   * Only an UNQUOTED name can be one: a quoted `"like"` arrives as a `literal` and
   * is a legal column name in every dialect, so the guard keys on the node type as
   * well as the text. See `RESERVED_AS_COLUMN_NAME` for the measured counts and for
   * why this list is two words and not the whole keyword set.
   */
  private reservedColumnName(node: Node): boolean {
    if (node.type !== "identifier") return false
    if (!RESERVED_AS_COLUMN_NAME.has(node.text.toLowerCase())) return false
    return true
  }

  /**
   * A `CONSTRAINT <name> FOREIGN KEY` the grammar could not build a `constraint`
   * node for arrives as an ERROR whose own children are still
   * `keyword_constraint` + `identifier`. Rebuild a constraint-shaped view of it
   * so `processConstraint` has a node to read, and say so in the symbol's
   * metadata — the recovery is deterministic, but it is a recovery.
   */
  private recoverNamedConstraint(node: Node): Node | null {
    if (node.type !== "ERROR" && !node.hasError) return null
    const text = node.text
    if (!opensWithConstraintKeyword(text)) return null
    const children = this.namedChildren(node)
    const keywordAt = children.findIndex((c) => c.type === "keyword_constraint")
    if (keywordAt < 0) return null
    const nameAt = children.findIndex((c, i) => i > keywordAt && identifierTypes.has(c.type))
    if (nameAt < 0) return null
    // The `constraint` node the grammar DID build (the `KEY (…) REFERENCES …`
    // remainder) is a sibling further along the same `constraints` list; hand
    // back a synthetic view only if one exists in this subtree.
    const rest = this.descendants(node, "constraint")[0]
    void rest
    return node
  }

  private processColumn(node: Node, table: SqlSymbol, state: ParseState): void {
    const rawName = node.childForFieldName?.("name") ?? this.firstIdentifier(node)
    if (!rawName || !identifierTypes.has(rawName.type)) return
    if (this.reservedColumnName(rawName)) {
      state.ambiguity.reservedNameSymbolsSuppressed++
      return
    }

    let isPrimaryKey = false
    let isUnique = false
    let isNullable = true
    let references: string | undefined
    let referenceNode: Node | null = null

    const children = this.namedChildren(node)
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (child.type === "keyword_primary") isPrimaryKey = true
      if (child.type === "keyword_unique") isUnique = true
      if (child.type === "keyword_not" && children[i + 1]?.type === "keyword_null") isNullable = false
      /**
       * A foreign key is an `object_reference` that FOLLOWS `keyword_references`.
       * Matching any `object_reference` child instead is what turned every
       * user-defined column type into a fabricated foreign key:
       *   CREATE TABLE t (b my_schema.my_type)
       *     → references t -> my_type, pattern "Foreign Key Constraints"
       * The grammar makes the two cases unambiguous — `custom_type` sits
       * directly after the name, a REFERENCES target sits after
       * `keyword_references` — so the position is the discriminator, not a guess.
       */
      if (child.type === "object_reference" && children[i - 1]?.type === "keyword_references") {
        referenceNode = child
        references = this.referenceLeaf(child, state)
      }
    }

    const column = this.createSymbol(
      this.identifierName(rawName, state),
      ASTEngine.SymbolKind.Property,
      rawName,
      table,
      state,
      {
        type: "column",
        sqlType: this.columnType(node, state),
        isPrimaryKey,
        isUnique,
        isNullable,
        references,
      },
    )
    // `memberKind` here as well as in `createSymbol`: this call exists for the paths where
    // `createSymbol` returned early without emitting (an already-seen identity), and a key without
    // the disambiguator would NOT dedup against the one `createSymbol` did emit — the same
    // containment fact stored twice, once with the member's kind and once without.
    this.addRelationship(ASTEngine.RelationshipType.Contains, table.name, column.name, state, { memberKind: ASTEngine.SymbolKind.Property }, this.range(rawName, state).startLine, table.id, column.id)
    if (isPrimaryKey) this.addPattern("Primary Key Constraint", state)
    if (isUnique) this.addPattern("Unique Constraint", state)
    if (references && referenceNode) {
      this.addPattern("Foreign Key Constraints", state)
      this.addRelationship(ASTEngine.RelationshipType.References, table.name, references, state, {
        constraint: "foreign_key",
        column: column.name,
      })
    }
  }

  /**
   * A column's declared type.
   *
   * The grammar puts `type` on the type node and, for an array, on
   * `array_size_definition` as well — `childForFieldName("type")` returns only
   * the first, so `c int[]` reported `"int"`. Both fields are read and the
   * array suffix appended. A user-defined type arrives as `custom_type` (which
   * `childForFieldName("type")` also resolves) and is returned whole, so
   * `my_schema.my_type` and `character varying(20)` survive intact.
   */
  private columnType(node: Node, state: ParseState): string | undefined {
    const parts: { text: string; startIndex: number; endIndex: number }[] = []
    for (let i = 0; i < node.childCount; i++) {
      const field = node.fieldNameForChild(i)
      if (field !== "type" && field !== "custom_type") continue
      const child = node.child(i)
      if (!child) continue
      // Skip the name, which some reductions also label.
      if (child.type === "identifier" || child.type === "literal") continue
      if (parts.some((p) => p.startIndex === child.startIndex)) continue
      parts.push({ text: child.text, startIndex: child.startIndex, endIndex: child.endIndex })
    }
    if (parts.length === 0) {
      const fallback = node.childForFieldName?.("type") ?? node.childForFieldName?.("custom_type")
      if (fallback) parts.push({ text: fallback.text, startIndex: fallback.startIndex, endIndex: fallback.endIndex })
    }
    void state
    if (parts.length === 0) return undefined
    parts.sort((a, b) => a.startIndex - b.startIndex)
    // `type` sits on BOTH the type node and `array_size_definition` for `int[]`,
    // and `childForFieldName` returns only the first — hence both, joined by
    // byte adjacency so the source's own spelling survives (`int[]`, not
    // `int []`).
    let out = ""
    for (const part of parts) {
      if (out && part.startIndex > parts[parts.indexOf(part) - 1].endIndex) out += " "
      out += part.text
    }
    return out
  }

  private processConstraint(node: Node, table: SqlSymbol, state: ParseState): void {
    const children = this.namedChildren(node)
    const keywordAt = children.findIndex((c) => c.type === "keyword_constraint")
    let nameNode: Node | null = null
    if (keywordAt >= 0) {
      nameNode = children.slice(keywordAt + 1).find((c) => identifierTypes.has(c.type)) ?? null
    } else {
      nameNode = node.childForFieldName?.("name") ?? null
    }
    // MySQL's `UNIQUE KEY <name> (cols)` puts the index name in a direct `identifier` that PRECEDES
    // the column list.
    //
    // ORDER IS THE WHOLE DISCRIMINATOR, and pass 3 found the shape that makes it necessary. A FOREIGN
    // KEY with no `CONSTRAINT` name also has direct `identifier` children, and they are the
    // REFERENCED table's columns, sitting AFTER `ordered_columns`:
    //
    //   foreign key (a, b) references u (x, y)
    //     constraint
    //       keyword_foreign  keyword_key
    //       ordered_columns (a, b)        <- LOCAL columns, nested under `column`
    //       keyword_references  object_reference u
    //       identifier x  identifier y    <- DIRECT children: u's columns
    //
    // `directChild(node, "identifier")` returned `x`, so the analyzer published `constant:x` owned by
    // the referencing table — a declaration the file does not contain. Measured on the corpus at
    // HEAD before this fix: **57 phantom constants in 23 files**, e.g. two `constant:scope_id` under
    // `auth_account` in `boundary/.../0/07_auth.up.sql` (lines 90 and 94, one per foreign key, both
    // named after `auth_method`'s first column) against the real `property:scope_id` at line 72.
    //
    // Why it is expensive rather than cosmetic: a fabricated symbol is a row a consumer reads as a
    // declaration, and it is also what made 51 of the 100 intra-file-ambiguous `contains` targets
    // ambiguous — the collision `metadata.memberKind` was added for could not be closed while the
    // second declaration was synthetic.
    if (!nameNode && keywordAt < 0) {
      const cand = this.directChild(node, "identifier")
      // The first column list is `ordered_columns`, or a bare `column` in the reduced shape.
      const cols = children.find((c) => c.type === "ordered_columns" || c.type === "column")
      if (cand && (!cols || cand.startIndex < cols.startIndex)) nameNode = cand
    }

    const hasPrimary = this.containsChildType(node, "keyword_primary")
    const hasUnique = this.containsChildType(node, "keyword_unique")
    // A constraint's target is the `object_reference` after `keyword_references`.
    // "Any object_reference" was wrong here for the same reason it was wrong on a
    // column: a CHECK expression or an ordered-column list has no reference, but
    // a name that is not a REFERENCES target would have been read as one.
    const referenceNode = this.referencesTarget(node)
    const reference = referenceNode ? this.referenceLeaf(referenceNode, state) : undefined
    const recovered = node.type === "ERROR"

    if (nameNode) {
      const constraint = this.createSymbol(
        this.identifierName(nameNode, state),
        ASTEngine.SymbolKind.Constant,
        nameNode,
        table,
        state,
        {
          type: "constraint",
          constraintKind: reference ? "foreign_key" : hasPrimary ? "primary_key" : hasUnique ? "unique" : "check",
          ...(recovered ? { recoveredFromErrorRegion: true } : {}),
        },
      )
      this.addRelationship(ASTEngine.RelationshipType.Contains, table.name, constraint.name, state, { memberKind: ASTEngine.SymbolKind.Constant }, this.range(nameNode, state).startLine, table.id, constraint.id)
    }
    if (hasPrimary) this.addPattern("Primary Key Constraint", state)
    if (hasUnique) this.addPattern("Unique Constraint", state)
    if (reference) {
      this.addPattern("Foreign Key Constraints", state)
      this.addRelationship(ASTEngine.RelationshipType.References, table.name, reference, state, { constraint: "foreign_key" })
    }
  }

  /** The `object_reference` a `REFERENCES` clause points at, if there is one. */
  private referencesTarget(node: Node): Node | null {
    const children = this.namedChildren(node)
    for (let i = 0; i < children.length; i++) {
      if (children[i].type === "keyword_references" && children[i + 1]?.type === "object_reference") {
        return children[i + 1]
      }
    }
    return null
  }

  // ---------------------------------------------------------------- views / indexes

  private processView(node: Node, state: ParseState): void {
    const object = this.firstDescendant(node, "object_reference")
    const nameNode = object ? this.referenceNameNode(object) : this.firstIdentifier(node)
    if (!nameNode) return
    const kind = node.type === "create_materialized_view" ? "materialized_view" : "view"
    const view = this.createSymbol(
      this.identifierName(nameNode, state),
      ASTEngine.SymbolKind.Class,
      nameNode,
      null,
      state,
      { type: kind, isSchemaEntity: true, qualifiedName: object ? this.referenceText(object, state) : this.identifierName(nameNode, state) },
    )
    this.addPattern(kind === "view" ? "Views" : "Materialized Views", state)
    const query = this.firstDescendant(node, "create_query")
    if (query) this.processQuery(query, state, view)
  }

  private processIndex(node: Node, state: ParseState): void {
    const identifiers = this.namedChildren(node).filter((c) => c.type === "identifier" || c.type === "literal")
    const nameNode = identifiers[0] ?? this.firstIdentifier(node)
    if (!nameNode) return
    const object = this.firstDescendant(node, "object_reference")
    const tableName = object ? this.referenceLeaf(object, state) : undefined

    // An index the source NEVER NAMES. PostgreSQL writes these freely —
    // `CREATE INDEX ON hdb_catalog.event_log (trigger_name)` — and the grammar
    // says so structurally: a `create_index` whose own-name field (`column`) is
    // absent has no identifier child before its `ON` clause, so `identifiers[0]`
    // is undefined and `firstIdentifier` walks INTO the `object_reference` and
    // returns its first identifier instead.
    //
    // That returned the SCHEMA QUALIFIER. Measured over the 1,962-file corpus:
    // 1,486 `create_index` nodes, 8 of them unnamed (0.54%), and the 8 produced
    // symbols named after a schema — `hdb_catalog` six times across
    // hasura-engine/server/src-rsr/{init_pg_source.sql,migrations/2_to_3.sql,…},
    // plus two in boundary/…/68_wh_session_facts.up.sql. So `event_log` was
    // published as containing a member called `hdb_catalog`, which is a
    // DECLARATION THAT DOES NOT EXIST in any reading of the source: the index's
    // real name is chosen by the server at creation time and is not knowable from
    // the text. The independent oracle in
    // `validation/m14/fixtures/sql/sql-contains-oracle.mts` is what found this,
    // by reporting the edge as analyzer-only with the member name equal to a
    // schema qualifier rather than a declaration.
    //
    // Nothing is emitted for it. A synthetic name would be a fabricated symbol; the
    // `references` edge from index to table would name a symbol that is not
    // there. The index is still COUNTED, so the omission is a countable number
    // rather than a silent gap, and the table it indexes is still read by every
    // other path in this file.
    let hasOwnName = false
    for (let i = 0; i < node.childCount; i++) {
      if (node.fieldNameForChild(i) === "column") {
        hasOwnName = true
        break
      }
    }
    if (!hasOwnName) {
      state.ambiguity.unnamedIndexSkipped++
      return
    }

    const name = this.identifierName(nameNode, state)
    // The owner, when the table it indexes is already a symbol in this file.
    //
    // It usually is not. `CREATE TABLE` and `CREATE INDEX` are sibling
    // statements, so a migration that writes the index before the table — and the
    // corpus has 70 such containment edges whose member symbol carries
    // `ownerName: undefined` — leaves nothing to attach to. Before pass 2 this was
    // unconditional: `parent` was hardcoded `null`, so EVERY index symbol in the
    // corpus had no owner, while the edge two lines below said the table contains
    // it. The edge and the symbol's own metadata then disagreed, and both
    // `bb_graph`'s owner-cascade and `bb_impact`'s reverse walk read `ownerName`,
    // so the member looked like an orphan that happened to be mentioned in an edge.
    // A later `CREATE TABLE` of the same name is adopted as the owner rather than
    // re-creating the symbol, because the edge already names the table and two
    // symbols for one index would break the id-keyed consumers.
    const owner = tableName ? this.existingSymbol(tableName, ASTEngine.SymbolKind.Class, state) : undefined
    this.createSymbol(name, ASTEngine.SymbolKind.Constant, nameNode, owner ?? null, state, {
      type: "index",
      indexName: name,
      table: tableName,
      columns: this.identifierTexts(this.firstDescendant(node, "index_fields"), state),
      ...(tableName && !owner ? { ownerDeclaredLater: true } : {}),
    })
    this.addPattern("Custom Indexes", state)
    if (tableName) {
      this.addRelationship(ASTEngine.RelationshipType.References, name, tableName, state, { dependency: true, indexOn: tableName })
      // `memberKind` here too, because the owner's table may be declared LATER in the file and so
      // `owner` was null above — `createSymbol` emits no containment edge without a parent, and this
      // is the edge that survives. An index and a column of the same name under the same table is the
      // collision `memberKind` exists to resolve; leaving it off this path would leave exactly those
      // edges ambiguous, which is the case the key was added for.
      this.addRelationship(ASTEngine.RelationshipType.Contains, tableName, name, state, { memberKind: ASTEngine.SymbolKind.Constant }, this.range(nameNode, state).startLine, owner?.id ?? tableName, owner ? `${owner.id}.${name}` : name)
      if (state.metadata.performanceScore !== undefined) state.metadata.performanceScore += 10
    }
  }

  // ---------------------------------------------------------------- functions

  private processFunction(node: Node, state: ParseState): void {
    this.processCallable(node, state, { kind: ASTEngine.SymbolKind.Function, pattern: "Stored Functions" })
  }

  private processProcedure(node: Node, state: ParseState): void {
    this.processCallable(node, state, { kind: ASTEngine.SymbolKind.Function, pattern: "Procedures", type: "procedure" })
  }

  private processCallable(
    node: Node,
    state: ParseState,
    opts: { kind: ASTEngine.SymbolKind; pattern: string; type?: string },
  ): void {
    const object = this.firstDescendant(node, "object_reference")
    const nameNode = object ? this.referenceNameNode(object) : this.firstIdentifier(node)
    if (!nameNode) return
    const name = this.identifierName(nameNode, state)

    const params = this.callableParameters(node, state)
    const returns = this.returnTypeText(node, state)
    const returnsTable = this.returnsTableNode(node)

    this.createSymbol(name, opts.kind, nameNode, null, state, {
      ...(opts.type ? { type: opts.type } : {}),
      functionName: name,
      qualifiedName: object ? this.referenceText(object, state) : name,
      sqlFunction: true,
      ...(returnsTable ? { returnsTable: true } : {}),
    }, { parameters: params, returnType: returns })

    this.addPattern(opts.pattern, state)
    this.processQueryDependencies(node, null, state, name)
    this.processCalls(node, name, state)
  }

  /**
   * A parameter's declared type, read from the grammar's own layout.
   *
   * `function_argument` has NO `type` field at all — only `custom_type`, and only
   * when the type is a user-defined name. The builtin type is simply the child
   * after the parameter's name, which is why the previous accessor (matching
   * `type` or `keyword_*`) lost `integer`, `bigint`, `numeric`, `varchar`,
   * `timestamp` and `uuid` — 69 parameters on the corpus, and inconsistently:
   * `UUID` and `TEXT` came through, `bigint` did not.
   *
   * It also matched the mode keyword first, so `IN a integer` produced
   * `{ name: "a", type: "IN" }` — a fabricated type. Everything from the name to
   * the DEFAULT is the type; the mode keyword sits BEFORE the name and so falls
   * outside the span on its own.
   */
  private callableParameters(node: Node, state: ParseState): ASTEngine.Parameter[] {
    const params: ASTEngine.Parameter[] = []
    const args = this.directChild(node, "function_arguments")
    if (args) {
      for (const argument of this.namedChildren(args)) {
        if (argument.type !== "function_argument") continue
        const param = this.functionArgument(argument, state)
        if (param) params.push(param)
      }
    }
    // `RETURNS TABLE (a int, b text)` declares OUT parameters in the grammar's
    // own `column_definitions`, which is not `function_arguments`, so they were
    // dropped entirely.
    const table = this.returnsTableNode(node)
    if (table) {
      for (const column of this.namedChildren(table)) {
        if (column.type !== "column_definition") continue
        const nameNode = column.childForFieldName?.("name") ?? this.firstIdentifier(column)
        if (!nameNode) continue
        params.push({
          name: this.identifierName(nameNode, state),
          type: this.columnType(column, state),
          direction: "out",
        })
      }
    }
    return params
  }

  private functionArgument(argument: Node, state: ParseState): ASTEngine.Parameter | null {
    const nameNode = argument.childForFieldName?.("name") ?? this.firstIdentifier(argument)
    if (!nameNode) return null
    const children = this.namedChildren(argument)
    // web-tree-sitter hands back a NEW wrapper object on every `namedChild(i)`,
    // so the name node found by traversal is never `===` the child. Positions
    // are the identity that holds.
    const nameIndex = children.findIndex((c) => c.startIndex === nameNode.startIndex)
    const hasDefault = children.some((c) => c.type === "keyword_default")
    const type = this.spanAfter(argument, nameNode, (c) => c.type === "keyword_default" || c.type === "literal")
    const before = nameIndex >= 0 ? children.slice(0, nameIndex) : []
    const modeNode = before.find((c) => c.type === "keyword_inout")
      ?? before.find((c) => c.type === "keyword_in")
      ?? before.find((c) => c.type === "keyword_out")
    const param: ASTEngine.Parameter = { name: this.identifierName(nameNode, state) }
    if (type) param.type = type
    if (hasDefault) param.isOptional = true
    const direction = modeNode?.type === "keyword_inout" ? "inout" : modeNode?.type === "keyword_in" ? "in" : modeNode?.type === "keyword_out" ? "out" : undefined
    if (direction) param.direction = direction
    return param
  }

  /**
   * The source text between `fromExclusive` and the first child that `stopAt`
   * accepts, read out of the container's own text so the spacing is the
   * source's own (`int[]`, not `int []`; `numeric(10,2)`, not `numeric (10,2)`).
   */
  private spanAfter(container: Node, fromExclusive: Node, stopAt: (child: Node) => boolean): string {
    const from = fromExclusive.endIndex - container.startIndex
    let to = container.endIndex - container.startIndex
    for (const child of this.namedChildren(container)) {
      if (child.startIndex < fromExclusive.endIndex) continue
      if (stopAt(child)) {
        to = child.startIndex - container.startIndex
        break
      }
    }
    if (to <= from) return ""
    return container.text.substring(from, to).trim()
  }

  /** The `column_definitions` of a `RETURNS TABLE (...)`, if that is the return. */
  private returnsTableNode(node: Node): Node | null {
    const children = this.namedChildren(node)
    const returnsAt = children.findIndex((c) => c.type === "keyword_returns")
    if (returnsAt < 0) return null
    if (children[returnsAt + 1]?.type !== "keyword_table") return null
    return children[returnsAt + 2]?.type === "column_definitions" ? children[returnsAt + 2] : null
  }

  /**
   * Everything after `RETURNS`, up to the body or the language clause.
   *
   * The previous version took the single next sibling, which read `int` for
   * `RETURNS int[]` (the `[]` is a following `array_size_definition`), `SETOF`
   * for `RETURNS SETOF record`, and `TABLE` for `RETURNS TABLE (a int, b text)`.
   */
  private returnTypeText(node: Node, state: ParseState): string | undefined {
    const children = this.namedChildren(node)
    const returnsAt = children.findIndex((c) => c.type === "keyword_returns")
    if (returnsAt < 0) return undefined
    void state
    return this.spanAfter(
      node,
      children[returnsAt],
      (c) => c.type === "function_body" || c.type === "function_language"
        || c.type === "function_volatility" || c.type === "function_strictness",
    ) || undefined
  }

  // ---------------------------------------------------------------- triggers

  /**
   * A trigger's name, its table, and the function it executes.
   *
   * These were read as the FIRST THREE `object_reference`s anywhere in the
   * subtree. A `WHEN (old.a <> new.a)` clause contributes two more
   * (`old` and `new` are `object_reference`s in this grammar), so the action
   * function was read as `old` and the analyzer emitted
   * `calls tg -> old` instead of `calls tg -> audit_it`. The three references are
   * read from the trigger's own top level instead: the first is the name, the one
   * after `keyword_on` is the table, and the last is the executed routine.
   */
  private processTrigger(node: Node, state: ParseState): void {
    const top = this.namedChildren(node).filter((c) => c.type === "object_reference")
    if (top.length === 0) return
    const nameRef = top[0]
    const onAt = this.namedChildren(node).findIndex((c) => c.type === "keyword_on")
    const tableRef = onAt >= 0
      ? this.namedChildren(node).slice(onAt + 1).find((c) => c.type === "object_reference") ?? null
      : top[1] ?? null
    const actionRef = top.length > 1 ? top[top.length - 1] : null
    const nameNode = this.referenceNameNode(nameRef)
    if (!nameNode) return
    const name = this.identifierName(nameNode, state)
    const target = tableRef && tableRef !== nameRef ? this.referenceLeaf(tableRef, state) : undefined
    const action = actionRef && actionRef !== nameRef && actionRef !== tableRef ? this.referenceLeaf(actionRef, state) : undefined

    this.createSymbol(name, ASTEngine.SymbolKind.Function, nameNode, null, state, {
      type: "trigger",
      isTrigger: true,
      targetTable: target,
      actionFunction: action,
    })
    this.addPattern("Triggers", state)
    if (target) this.addRelationship(ASTEngine.RelationshipType.References, name, target, state, { triggerTarget: true })
    // The action's qualification travels with the edge, for the same reason
    // `processCalls` passes it: `EXECUTE FUNCTION app.f()` names its schema, and a
    // `calls` edge that discarded that was published as `usage_contextual`.
    if (action) {
      const parts = actionRef ? this.referenceParts(actionRef, state) : []
      this.addRelationship(ASTEngine.RelationshipType.Calls, name, action, state,
        { triggerAction: true, ...(parts.length > 1 ? { qualified: parts.join(".") } : {}) })
    }
  }

  // ---------------------------------------------------------------- types / containers

  private processType(node: Node, state: ParseState): void {
    const object = this.firstDescendant(node, "object_reference")
    const nameNode = object ? this.referenceNameNode(object) : this.firstIdentifier(node)
    if (!nameNode) return
    const enumElements = this.firstDescendant(node, "enum_elements")
    const values = this.literalTexts(enumElements)
    const attributes = this.directChild(node, "column_definitions")
    const fields = attributes
      ? this.namedChildren(attributes)
        .filter((c) => c.type === "column_definition")
        .map((c) => {
          const fieldName = c.childForFieldName?.("name") ?? this.firstIdentifier(c)
          return fieldName ? this.identifierName(fieldName, state) : undefined
        })
        .filter((v): v is string => !!v)
      : []
    this.createSymbol(this.identifierName(nameNode, state), ASTEngine.SymbolKind.Type, nameNode, null, state, {
      type: values.length > 0 ? "enum" : "custom_type",
      enumValues: values,
      ...(fields.length ? { fields } : {}),
      customType: true,
    })
    this.addPattern(values.length > 0 ? "Enum Types" : "Custom Types", state)
  }

  private processNamedContainer(node: Node, kind: ASTEngine.SymbolKind, type: string, state: ParseState): void {
    const object = this.firstDescendant(node, "object_reference")
    const nameNode = object ? this.referenceNameNode(object) : this.firstIdentifier(node)
    if (!nameNode) return
    this.createSymbol(this.identifierName(nameNode, state), kind, nameNode, null, state, { type, isSchemaEntity: true })
    this.addPattern(type === "schema" ? "Schemas" : type === "sequence" ? "Sequences" : type === "extension" ? "Extensions" : "Roles", state)
  }

  /**
   * `CREATE EXTENSION name` — a declaration AND a dependency, and only the
   * declaration was being read.
   *
   * The extension is the closest thing SQL has to a separately published unit: it
   * ships its own types, functions and operators, it lives outside this unit, and
   * the database cannot run this file without it. `processNamedContainer` recorded
   * the symbol and stopped there, so 27 declarations over the 1,460-file census
   * produced 27 `module` symbols and **no edge at all** — a real cross-unit
   * dependency, invisible in the graph, in the one construct where SQL genuinely
   * has one.
   *
   * The edge is `imports`, and it is the same type the psql `\i`/`\ir` pass emits
   * for a different reason: a dependency on a named artifact resolved from outside
   * the file before the file's own SQL can mean anything. The two mechanisms are
   * kept distinguishable in metadata (`extensionInstall` vs `psqlInclude`) because
   * they answer different questions — one is "this file loads another FILE", the
   * other is "this file requires another DISTRIBUTION to be installed" — and a
   * consumer that cannot tell them apart will read a `\i schema.sql` edge as
   * evidence about the environment.
   *
   * WHY the FILE MODULE as the SOURCE and why the target is an external name. The
   * extension is not declared by this file; it is installed into the DATABASE.
   * Labelling the edge `external` keeps it distinguishable from a psql include,
   * whose target IS a file in this repository and is in principle resolvable. That
   * makes the extension edges the only `imports` edges in this lane with a target
   * that can never bind, which is a property of the construct and is stated here
   * rather than left for a reader to discover from the resolution rate.
   *
   * `evidenceClass` is `structural`: `create_extension` is a visible rule and the
   * name is in the `object_reference` the rule puts there. Nothing here is a name
   * match. `CREATE EXTENSION IF NOT EXISTS` is the same shape with a guard
   * keyword, so it is the same edge — the extension is still required.
   */
  private processExtension(node: Node, state: ParseState): void {
    this.processNamedContainer(node, ASTEngine.SymbolKind.Module, "extension", state)
    const object = this.firstDescendant(node, "object_reference")
    const nameNode = object ? this.referenceNameNode(object) : this.firstIdentifier(node)
    if (!nameNode) {
      state.ambiguity.includeNonLiteral++
      return
    }
    const name = this.identifierName(nameNode, state)
    if (SQL_KEYWORDS.has(name.toLowerCase())) {
      state.ambiguity.keywordTargetsSuppressed++
      return
    }
    const line = node.startPosition.row + state.slice.rowOffset + 1
    this.addRelationship(ASTEngine.RelationshipType.Imports, state.fileModuleName, name, state, {
      extensionInstall: true,
      external: true,
      fileDependency: false,
      scope: "database",
      line,
    })
    state.ambiguity.extensionImportsEmitted++
    state.imports.push({
      module: name,
      items: [],
      importType: "sql_extension",
      lineNumber: line,
      line,
      range: this.range(node, state),
      isExternal: true,
      metadata: { extensionInstall: true, scope: "database" },
    })
  }

  private processDatabase(node: Node, state: ParseState): void {
    const object = this.directChild(node, "object_reference")
    const nameNode = object ? this.referenceNameNode(object) : this.firstIdentifier(node)
    if (!nameNode) return
    this.createSymbol(this.identifierName(nameNode, state), ASTEngine.SymbolKind.Namespace, nameNode, null, state, {
      type: "database",
      isSchemaEntity: true,
    })
    this.addPattern("Databases", state)
  }

  /**
   * `CREATE POLICY <name> ON <table> …` — a row-level-security policy.
   *
   * The name is the first `object_reference` and the table is the one after
   * `keyword_on`; both are real schema entities, so the policy is a symbol and
   * the table is an edge. `AS PERMISSIVE|RESTRICTIVE` and `TO <role>` are
   * deliberately not edged: a role is not a table, which is the same rule the
   * GRANT rule is written to keep.
   *
   * The policy's USING/WITH CHECK expressions are read through the same
   * declaration sweep as any other query node, so tables named inside them are
   * still reached.
   */
  private processPolicy(node: Node, state: ParseState): void {
    const children = this.namedChildren(node)
    const nameRef = children.find((c) => c.type === "object_reference")
    const onAt = children.findIndex((c) => c.type === "keyword_on")
    const targetRef = onAt >= 0 ? children.slice(onAt + 1).find((c) => c.type === "object_reference") ?? null : null
    const nameNode = nameRef ? this.referenceNameNode(nameRef) : null
    if (!nameRef || !nameNode) return
    const name = this.identifierName(nameNode, state)
    this.createSymbol(name, ASTEngine.SymbolKind.Constant, nameNode, null, state, {
      type: "policy",
      isSchemaEntity: true,
      ...(targetRef ? { policyOn: this.referenceLeaf(targetRef, state) } : {}),
    })
    this.addPattern("Row Level Security", state)
    const target = targetRef ? this.referenceLeaf(targetRef, state) : undefined
    if (target) this.addRelationship(ASTEngine.RelationshipType.References, name, target, state, { policyOn: true })
  }

  /**
   * `DO $$ … $$` — an anonymous procedural block.
   *
   * It declares nothing, so it mints no symbol, but the body is a real query
   * when the grammar could parse it (`EXECUTE format('DROP POLICY …')` and
   * `SELECT … FROM pg_policies` are the shapes a migrations corpus is full of),
   * so its table references are read and the procedural pattern is reported.
   */
  private processDo(node: Node, state: ParseState): void {
    this.addPattern("Anonymous Procedural Block", state)
    this.bumpComplexity(node, state)
    this.processQueryDependencies(node, null, state)
    this.processCalls(node, state.fileModuleName, state)
  }

  // ---------------------------------------------------------------- dml

  private recordDml(node: Node, operation: string, state: ParseState): void {
    const scope = node.parent?.type === "statement" ? node.parent : node
    const object = this.dmlTargetNode(node)
    const target = object ? this.referenceLeaf(object, state) : this.referenceLeaf(this.firstDescendant(scope, "object_reference"), state)
    if (target) {
      // The qualification travels with the edge. `INSERT INTO app.t` names its
      // schema and was published as `usage_contextual` because only the leaf was
      // read here — the same defect `addTableEdge` never had, in the one DML path
      // that resolves its own reference node.
      const parts = object ? this.referenceParts(object, state) : []
      this.addRelationship(ASTEngine.RelationshipType.Uses, state.fileModuleName, target, state, {
        operation,
        tableReference: true,
        ...(parts.length > 1 ? { qualified: parts.join(".") } : {}),
      })
    }
    this.addPattern(`${operation.toUpperCase()} Statements`, state)
    this.processQueryDependencies(scope, null, state)
  }

  /**
   * `MERGE INTO t USING s` — the rule is hidden (`_merge_statement`), so there is
   * no `merge` node: the keywords and both references are inlined into
   * `statement`. Both tables are real dependencies and neither was emitted.
   */
  private processMerge(node: Node, state: ParseState): void {
    for (const ref of this.namedChildren(node).filter((c) => c.type === "object_reference")) {
      const target = this.referenceLeaf(ref, state)
      if (target) this.addRelationship(ASTEngine.RelationshipType.Uses, state.fileModuleName, target, state, { operation: "merge", tableReference: true })
    }
    this.addPattern("MERGE Statements", state)
  }


  private processTruncate(node: Node, state: ParseState): void {
    for (const ref of this.namedChildren(node).filter((c) => c.type === "object_reference")) {
      const target = this.referenceLeaf(ref, state)
      if (target) this.addRelationship(ASTEngine.RelationshipType.Uses, state.fileModuleName, target, state, { operation: "truncate", tableReference: true })
    }
    this.addPattern("TRUNCATE Statements", state)
  }


  private processCopy(node: Node, state: ParseState): void {
    const target = this.referenceLeaf(this.firstDescendant(node, "object_reference"), state)
    if (target) this.addRelationship(ASTEngine.RelationshipType.Uses, state.fileModuleName, target, state, { operation: "copy", tableReference: true })
    this.addPattern("COPY Statements", state)
  }


  /**
   * A hidden-rule statement (`MERGE`, `TRUNCATE`, `COPY`) arrives as a KEYWORD
   * child of `statement`, because `_merge_statement` / `_truncate_statement` /
   * `_copy_statement` inline into their parent and emit no node of their own — so
   * no node of type `merge`/`truncate`/`copy` can exist to dispatch on. The
   * handler needs the enclosing `statement` (it holds the object_references), so
   * walk up SEEKING for it rather than by a fixed hop count: the first version
   * climbed four parents, sailed past `statement`, landed on `program`, and
   * emitted nothing.
   */
  /**
   * The nearest ANCESTOR `statement` — the scope a nested statement inherits.
   *
   * SQL attaches its `WITH` list to the STATEMENT, so a statement inside a `cte`
   * body, inside a plpgsql block or inside a dollar-quoted fragment inherits the
   * CTEs of the statement it is nested in, and nothing else. Distinct from
   * `enclosingStatement` above, which SEEKING includes the node itself and falls
   * back to it: this one starts at the parent and admits that there may be none,
   * because a top-level statement has no enclosing scope to inherit.
   *
   * `descendants` is transitive, so one level of lookup suffices however deeply
   * the statement is buried.
   */
  private ancestorStatement(node: Node): Node | null {
    let parent = node.parent
    while (parent) {
      if (parent.type === "statement") return parent
      parent = parent.parent
    }
    return null
  }

  private enclosingStatement(node: Node): Node {
    let current: Node | null = node
    while (current) {
      if (current.type === "statement") return current
      current = current.parent
    }
    return node
  }

  private processInlineMerge(keyword: Node, state: ParseState): void {
    this.processMerge(this.enclosingStatement(keyword), state)
  }

  private processInlineTruncate(keyword: Node, state: ParseState): void {
    this.processTruncate(this.enclosingStatement(keyword), state)
  }

  private processInlineCopy(keyword: Node, state: ParseState): void {
    this.processCopy(this.enclosingStatement(keyword), state)
  }

  /** `RETURNING col` names columns of the statement's own target table. */
  private processReturning(node: Node, state: ParseState): void {
    const columns = this.identifierTexts(node, state)
    if (columns.length === 0) return
    this.addPattern("RETURNING Clause", state)
  }

  /**
   * psql meta-commands. `\i` / `\ir` name another FILE, which is an import; the
   * other 121 shapes over the census corpus do not, and are counted rather than
   * silently ignored so a command the grammar starts producing later appears in
   * a number instead of in nothing.
   *
   * `psql_meta_command` is a LEAF token — the whole `\ir schema.sql` is one node
   * with no children — so both the command word and its argument have to be read
   * out of that one string. A character scan rather than a regex, per this
   * lane's zero-regex policy (`reviews/regex-policy.md`, and
   * `validation/m12/results/regex-census.json` which once recorded SQL at all as
   * unregistered).
   *
   * Three guards, each of which has already cost something if dropped:
   *   - the command must be `i` or `ir` exactly, so `\echo`, `\set`, `\gexec`,
   *     `\gset`, `\pset`, `\if`, `\endif` stay out (`\gset` writes a variable
   *     FROM a query, which is the opposite direction, and `\o`/`\g` write a
   *     query result TO a file, which is not a source dependency).
   *   - the argument must not begin with `:`. `\i :script` includes a file whose
   *     NAME is computed by an earlier `\set`, and a target invented from a
   *     variable name is a fabricated edge. Measured 0 on the corpus, so the
   *     guard costs nothing there and is kept for the corpus that uses it.
   *   - the argument must carry a SQL/dump suffix, so `\i` onto an extensionless
   *     name is skipped rather than resolved against nothing.
   *
   * The path is kept exactly as written — `../../orioledb.sql` is what the file
   * says and what a reader needs — with `relativeToScript` recording that `\ir`
   * resolves against the including script's own directory rather than psql's
   * working directory.
   */
  private processPsqlMetaCommand(node: Node, state: ParseState): void {
    const text = node.text
    if (text.length < 2 || text.charCodeAt(0) !== 92 /* \ */) return
    const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11
    let end = 1
    while (end < text.length && !isSpace(text.charCodeAt(end))) end++
    const command = text.slice(1, end).toLowerCase()
    if (!PSQL_INCLUDE_COMMANDS.has(command)) {
      state.ambiguity.psqlCommandsSkipped++
      return
    }
    let start = end
    while (start < text.length && isSpace(text.charCodeAt(start))) start++
    let stop = text.length
    while (stop > start && isSpace(text.charCodeAt(stop - 1))) stop--
    const argument = text.slice(start, stop)
    if (argument.length === 0) {
      state.ambiguity.includeNonLiteral++
      return
    }
    if (argument.charCodeAt(0) === 58 /* : */) {
      state.ambiguity.includeNonLiteral++
      return
    }
    for (let i = 0; i < argument.length; i++) {
      if (isSpace(argument.charCodeAt(i))) {
        state.ambiguity.includeNonLiteral++
        return
      }
    }
    const lowered = argument.toLowerCase()
    let suffixOk = false
    for (const suffix of PSQL_INCLUDE_SUFFIXES) {
      if (lowered.length > suffix.length && lowered.endsWith(suffix)) {
        suffixOk = true
        break
      }
    }
    if (!suffixOk) {
      state.ambiguity.includeNonLiteral++
      return
    }
    const line = node.startPosition.row + state.slice.rowOffset + 1
    const kind = `${command} ${argument} ${line}`
    if (state.includeKeys.has(kind)) return
    state.includeKeys.add(kind)
    this.addRelationship(ASTEngine.RelationshipType.Imports, state.fileModuleName, argument, state, {
      psqlInclude: true,
      includeKind: command,
      relativeToScript: command === "ir",
      fileDependency: true,
      line,
    })
    this.addPattern("psql Script Include", state)
    state.imports.push({
      module: argument,
      items: [],
      importType: "sql_import",
      lineNumber: line,
      line,
      range: this.range(node, state),
      isExternal: false,
      metadata: { psqlInclude: true, includeKind: command, relativeToScript: command === "ir" },
    })
  }

  /** `COMMENT ON <object> …` — the object named is a real dependency. */
  private processComment(node: Node, state: ParseState): void {
    this.addPattern("SQL Documentation", state)
    const children = this.namedChildren(node)
    const onAt = children.findIndex((c) => c.type === "keyword_on")
    const object = onAt >= 0 ? children.slice(onAt + 1).find((c) => c.type === "object_reference") ?? null : null
    if (!object) return
    // `COMMENT ON COLUMN t.c` — the object is a qualified COLUMN reference whose
    // table is the nested reference, so the dependency is the TABLE. `COMMENT ON
    // TABLE t` has a single-segment object and is the table already. Either way
    // the edge is taken from the reference's own parts, never from its last
    // segment, which for the column form is the column's name.
    const parts = this.referenceParts(object, state)
    // For the column form the parts are [schema?, table, COLUMN], so the table is
    // the second-to-last segment; the table form's own last segment is already the
    // table. Taking parts[0] instead would edge the SCHEMA on a qualified column
    // reference, which is the same class of error in the other direction.
    const isColumnComment = children.some((c) => c.type === "keyword_column")
    const target = isColumnComment && parts.length >= 2 ? parts[parts.length - 2] : parts[parts.length - 1]
    if (!target) return
    // The documented COLUMN is recorded, because without it the edge says only
    // "this table is mentioned" and the distinction a COMMENT ON COLUMN makes —
    // the thing the pre-fix read as the edge's target — is unrecoverable from the
    // result. It is also the fact a reader wants: which column is documented.
    const column = isColumnComment && parts.length >= 1 ? parts[parts.length - 1] : undefined
    this.addRelationship(ASTEngine.RelationshipType.References, state.fileModuleName, target, state, {
      operation: "comment",
      documented: true,
      ...(column && column !== target ? { column } : {}),
    })
  }

  /**
   * `GRANT` / `REVOKE`.
   *
   * The grammar rule keeps the grantee an `identifier`/`literal` and never an
   * `object_reference`, which is the structural reason `REVOKE SELECT ON t FROM
   * joe` can no longer publish `uses global->joe` — before the rule existed the
   * statement was an ERROR and the role name was reachable through a `from`
   * clause. The object the privilege applies to IS an `object_reference`, and it
   * is a real schema entity, so it is the one thing here that gets an edge.
   */
  private processGrant(node: Node, state: ParseState, operation: "grant" | "revoke"): void {
    this.addPattern("Permissions (GRANT/REVOKE)", state)
    // The `object` FIELD was removed here rather than waived. The grammar audit
    // validated every literal in this file against the real tree-sitter-sql wasm and
    // reported `object` as a field no node carries, so `childForFieldName("object")`
    // always returned undefined and the `??` fallback below carried the whole
    // behaviour. The comment above already said the object "IS an `object_reference`",
    // so the descendant search is what the code meant all along; the field read was a
    // guess that cost nothing and returned nothing.
    const object = this.firstDescendant(node, "object_reference")
    const target = object ? this.referenceLeaf(object, state) : undefined
    if (target) {
      this.addRelationship(ASTEngine.RelationshipType.References, state.fileModuleName, target, state, { operation, privilege: true })
    }
  }

  /**
   * Columns added by `ALTER TABLE … ADD COLUMN`.
   *
   * The grammar gives each added column its OWN `add_column` SIBLING rather than
   * one comma list, so `ALTER TABLE t ADD COLUMN a int, ADD COLUMN b text,
   * ADD COLUMN c numeric(6,2)` has three. Reading the first descendant published
   * only `a` and dropped the rest — measured on the corpus, a five-column
   * `ADD COLUMN IF NOT EXISTS …` migration published one of its five columns.
   */
  private processAlterTable(node: Node, state: ParseState): void {
    const table = this.referenceLeaf(this.directChild(node, "object_reference"), state)
    if (!table) return
    /**
     * THE INHERITANCE CLAUSE AS A REAL NODE — `ALTER TABLE child INHERIT parent` and
     * `ALTER TABLE child NO INHERIT parent`.
     *
     * Read BEFORE the `add_column` early-return, because under the patched grammar the clause IS
     * the whole statement and there is no `add_column` to return for. The `NO INHERIT` form is the
     * REMOVAL of the relation, so it publishes NO edge — under the mis-parse the analyzer had to
     * work that out structurally (`keyword_no` in the `alter_table`), and here the grammar says so
     * directly, which is the point of a real node.
     */
    /**
     * THE TABLE MUST BE A DECLARED SYMBOL, on this path exactly as on the mis-parse path below.
     * An `extends` edge whose SOURCE is an undeclared name is a dangling edge, and the mis-parse
     * path has always required the declaration — so requiring it here is CONSISTENCY, not a new
     * rule. (`ALTER TABLE c INHERIT p` in a file that never declares `c` therefore publishes
     * nothing under either grammar.)
     */
    const owner = state.symbols.find((s) => s.name === table && s.metadata?.type === "table")
    for (const spec of this.namedChildren(node).filter((c) => c.type === "inherit_specification")) {
      const isRemoval = this.namedChildren(spec).some((c) => c.type === "keyword_no")
      if (isRemoval) continue
      const parentNode = this.namedChildren(spec).find((c) => c.type === "object_reference")
      const parent = parentNode ? this.referenceLeaf(parentNode, state) : ""
      if (!parent || !owner) continue
      this.addRelationship(ASTEngine.RelationshipType.Extends, table, parent, state, {
        clause: "inherit",
        evidenceClass: "structural",
      }, this.range(spec, state).startLine)
    }
    const added = this.namedChildren(node).filter((c) => c.type === "add_column")
    if (added.length === 0) return
    if (!owner) return
    for (const add of added) {
      const definition = this.firstDescendant(add, "column_definition")
      if (!definition) continue
      const nameNode = definition.childForFieldName?.("name") ?? this.firstIdentifier(definition)
      if (!nameNode || !identifierTypes.has(nameNode.type)) continue
      /**
       * IS THIS COLUMN THE GRAMMAR'S MIS-PARSE OF AN `INHERIT` CLAUSE? The answer is structural
       * (`inheritClauseKind`), and it is the answer that separates the two legal SQL statements
       * that share this tree shape:
       *   `ALTER TABLE child INHERIT parent;`   → the mis-parse, and the parent is recoverable.
       *   `ALTER TABLE c ADD COLUMN inherit int;` → a REAL column, and `inherit` is a
       *     NON-RESERVED PostgreSQL keyword (PostgreSQL 18 keyword appendix, Table C.1), so the
       *     column must be PUBLISHED. Before 2026-10-21 it was not: the name guard deleted it and
       *     the `extends` rule read its type as a parent table.
       */
      const inheritKind = this.inheritClauseKind(nameNode, add, node)
      if (inheritKind === "inherit" || inheritKind === "noInherit" || this.reservedColumnName(nameNode)) {
        state.ambiguity.reservedNameSymbolsSuppressed++
        /**
         * `ALTER TABLE c INHERIT p` ARRIVES HERE AS A COLUMN NAMED `INHERIT` WHOSE TYPE IS THE
         * SUPERTYPE, and this branch used to drop the inheritance fact on the floor.
         *
         * The wired grammar cannot represent the clause, so it re-reads it as an ordinary column:
         * probed against the pinned wasm,
         *   `ALTER TABLE child INHERIT parent;`
         *   → (alter_table (keyword_alter) (keyword_table) (object_reference name:(identifier))
         *       (add_column (column_definition name:(identifier "INHERIT")
         *                    custom_type:(object_reference name:(identifier "parent")))))
         * The PARENT'S NAME SURVIVES in `custom_type`, so the fact is recoverable and `extends` is
         * emitted from it instead of the construct being counted as suppressed and gone.
         *
         * ONLY `inherit`, NEVER `like`. `CREATE TABLE c (LIKE p INCLUDING ALL)` parses with the
         * IDENTICAL shape — `column_definition name:(identifier "LIKE") custom_type:(object_reference "p")`
         * — so the identifier text is the only discriminator available, and it is the right one:
         * PostgreSQL's `LIKE` copies columns and creates NO inheritance relation, so an `extends`
         * edge for it would be a fabricated edge. The floor is kept for `like`; the edge is taken
         * for `inherit`.
         *
         * WHY THIS IS STILL ZERO-SITES ON OUR CORPUS, and why it is implemented anyway: the lane's
         * own construct probe reads `extends-inherits 0` and `extends-like 9` over the admitted
         * population, and the coverage rule keeps a `zero-sites` type IN the denominator precisely
         * because the analyzer implements it and only the corpus is quiet. This closes that gap.
         * The distinguishable case it CANNOT reach is stated rather than hidden:
         * `CREATE TABLE child (...) INHERITS (parent)` — note the plural, a different clause —
         * error-recovers to a TOP-LEVEL `(ERROR)` whose only children are `"INHERITS" "(" ")"`;
         * the parent identifier does not survive, so no name can be recovered from the tree.
         *
         * ⚠ TWO FABRICATED EDGES THIS USED TO PUBLISH, FOUND AND FIXED 2026-10-21 (SQL-D17).
         * The name test alone is NOT the discriminator, and this lane's own falsifier had only
         * ONE negative control — the `LIKE` copy — so it never asked the other two questions.
         *
         *   (a) A COLUMN THAT IS CALLED `inherit`. `ALTER TABLE c ADD COLUMN inherit int;` is
         *       legal PostgreSQL (`inherit` is a non-reserved keyword) and it parses to
         *         (add_column (keyword_add) (keyword_column)
         *                    (column_definition name:(identifier "inherit") type:(int ...)))
         *       — the IDENTICAL shape the inheritance clause produces, and the analyzer took the
         *       column's TYPE as the parent table: a FABRICATED `extends c -> int`.
         *       `ADD COLUMN inherit some_type` fabricated `extends c -> some_type` the same way.
         *
         *   (b) `ALTER TABLE c NO INHERIT p;` — the clause that REMOVES inheritance. It parses to
         *         (alter_table (keyword_alter) (keyword_table) (object_reference)
         *                    (ERROR (keyword_no))
         *                    (add_column (column_definition name:(identifier "INHERIT")
         *                                 custom_type:(object_reference name:(identifier "p")))))
         *       and the analyzer published `extends c -> p` for it — asserting the OPPOSITE of
         *       what the statement says.
         *
         * THE DISCRIMINATOR IS STRUCTURAL, and both halves are read off the tree:
         *   1. an explicit `ADD`/`COLUMN` keyword means the grammar SAW a column, so this is a
         *      column and the mis-parse did not happen; the inheritance clause has NEITHER
         *      keyword, because the grammar had nothing else to call it;
         *   2. a `keyword_no` anywhere in the `alter_table` means the clause is `NO INHERIT`, which
         *      removes the relation rather than asserting it.
         * With both guards, the only remaining shape is the mis-parse of a real `INHERIT` clause.
         * Fixtures: `sqld18-inherit-constructs.sql` — one positive control and FOUR negative
         * controls, each of which FAILED against the pre-fix code (measured, before/after, in
         * validation/m14/verification/SQL-VERDICT-2026-10-21.md §3).
         */
        if (inheritKind === "inherit") {
          const parentNode = definition.childForFieldName?.("type") ?? definition.childForFieldName?.("custom_type")
          const parentName = parentNode ? this.identifierName(parentNode, state) : ""
          if (parentName) {
            this.addRelationship(ASTEngine.RelationshipType.Extends, table, parentName, state, {
              clause: "inherit",
            }, this.range(nameNode, state).startLine)
          }
        }
        continue
      }
      const column = this.createSymbol(
        this.identifierName(nameNode, state),
        ASTEngine.SymbolKind.Property,
        nameNode,
        owner,
        state,
        { type: "column", sqlType: this.columnType(definition, state), addedByAlter: true },
      )
      this.addRelationship(ASTEngine.RelationshipType.Contains, table, column.name, state, { memberKind: ASTEngine.SymbolKind.Property }, this.range(nameNode, state).startLine, this.existingSymbol(table, ASTEngine.SymbolKind.Class, state)?.id ?? table, column.id)
    }
  }

  /**
   * WHAT IS THIS `ALTER TABLE` COLUMN, really? The wired grammar has no `INHERIT` clause, so
   * `ALTER TABLE c INHERIT p` arrives as
   *   (add_column (column_definition name:(identifier "INHERIT")
   *                custom_type:(object_reference name:(identifier "p"))))
   * — a column named INHERIT whose type is the parent table. THREE legal SQL statements arrive in
   * that shape, and the answer is STRUCTURAL, never a name list:
   *
   *   "column"    `ALTER TABLE c ADD COLUMN inherit int;` — a REAL column. `inherit` is a
   *               NON-RESERVED PostgreSQL keyword (PostgreSQL 18 keyword appendix, Table C.1:
   *               `INHERIT | non-reserved`), so this is legal SQL and the column is PUBLISHED.
   *               The grammar SAW the column: the `add_column` carries `keyword_add` and/or
   *               `keyword_column`.
   *   "inherit"   `ALTER TABLE c INHERIT p;` — the mis-parse of a real inheritance clause. The
   *               grammar saw NEITHER `ADD` nor `COLUMN`, because it had nothing else to call it,
   *               and there is no `NO`. The parent's name survives in `custom_type`, so the
   *               RELATION is recoverable and `extends` is published from it.
   *   "noInherit" `ALTER TABLE c NO INHERIT p;` — the clause that REMOVES inheritance. It parses
   *               to (alter_table … (ERROR (keyword_no)) (add_column (column_definition
   *               name:(identifier "INHERIT") custom_type:(object_reference "p")))), and it is
   *               NEITHER a column NOR a relation: publishing either asserts the opposite of what
   *               the statement says.
   *
   * `null` means the column is not one of these three — an ordinary column, and the caller's
   * business.
   */
  private inheritClauseKind(nameNode: Node, addColumn: Node, alterTable: Node): "column" | "inherit" | "noInherit" | null {
    if (nameNode.type !== "identifier") return null
    if (nameNode.text.toLowerCase() !== "inherit") return null
    if (this.directChild(addColumn, "keyword_add") !== null) return "column"
    if (this.directChild(addColumn, "keyword_column") !== null) return "column"
    if (this.descendants(alterTable, "keyword_no").length > 0) return "noInherit"
    return "inherit"
  }

  // ---------------------------------------------------------------- queries

  private processQuery(node: Node, state: ParseState, owner: SqlSymbol | null): void {
    if (this.containsType(node, "join")) this.addPattern("Join Query Mapping", state)
    if (this.containsType(node, "cte")) this.addPattern("Common Table Expressions (CTE)", state)
    if (this.containsType(node, "set_operation")) this.addPattern("Set Operations (UNION/INTERSECT/EXCEPT)", state)
    if (this.containsType(node, "subquery")) this.addPattern("Subqueries", state)
    if (this.containsType(node, "case")) this.addPattern("Conditional Logic (CASE/WHEN)", state)
    if (this.containsType(node, "all_fields")) {
      this.addPattern("SELECT *", state)
      if (state.metadata.performanceScore !== undefined) state.metadata.performanceScore = Math.max(0, state.metadata.performanceScore - 30)
      // Was pushed once per occurrence, so the insight list repeated verbatim.
      this.addInsight("SELECT * detected — consider explicit column selection", state)
    }
    this.bumpComplexity(node, state)
    this.processQueryDependencies(node, owner, state)
    this.processCalls(node, owner?.name ?? state.fileModuleName, state)
  }

  private processQueryDependencies(node: Node, owner: SqlSymbol | null, state: ParseState, sourceOverride?: string): void {
    const source = sourceOverride ?? owner?.name ?? state.fileModuleName
    /**
     * A CTE name is a local binding, and it shadows an UNQUALIFIED reference.
     * Matching on the bare leaf meant
     *   WITH x AS (SELECT 1) SELECT * FROM x JOIN public.x ON true
     * suppressed the real `public.x` edge too, and the file emitted no
     * relationship at all. A qualified reference is never a CTE.
     *
     * THE SCOPE IS TWO SETS, and the second one was missing until pass 2 found
     * it. Pass 1 fixed the DECLARATION SWEEP reaching a CTE body with an empty
     * scope; the shape that survived is a CTE body whose own name it references:
     *
     *   WITH RECURSIVE parse(i, s, a, b) USING KEY (s, a, b) AS (
     *     … FROM parse AS left_parse, recurring.parse AS right_parse …
     *   ) facts AS (SELECT … FROM parse) SELECT … FROM facts;
     *
     * (`duckdb/benchmark/recursive_cte/queries/performance/asql_cyk_using_key.sql`)
     *
     * `parse`'s body is a `statement` INSIDE the `cte` node that declares it, so
     * every set derived from that statement — the sweep's `ancestorStatement`
     * scope, and `descendants(node, "cte")` here — excludes `parse`, because the
     * node that names it is an ANCESTOR and not a descendant. PostgreSQL binds the
     * name in its own body with or without `RECURSIVE` (that is what makes the
     * recursive form work), so the reference is the CTE and publishing
     * `uses global->parse` names a table that no file can declare — the same
     * fabrication pass 1 removed from the other entry point, 33x over the corpus.
     *
     * WHY ONLY THE ANCESTOR CHAIN, and not every CTE in the enclosing statement.
     * An earlier attempt at a wider scope walked the ancestors and collected
     * everything under the with-clause, which shadowed real tables outside its
     * actual scope and broke four fixtures — the `localCtes` field comment on
     * `ParseState` records that. The chain here collects exactly the `cte` nodes
     * ON THE PATH from the node to the root, so it adds a CTE's own name and
     * nothing a later sibling declared.
     */
    const localCtes = this.cteScope(node, state)
    for (const relation of this.descendants(node, "relation")) {
      const object = this.namedChildren(relation).find((c) => c.type === "object_reference")
      if (!object) continue
      this.addTableEdge(source, object, localCtes, state)
    }
    for (const from of this.descendants(node, "from")) {
      for (const child of this.namedChildren(from)) {
        if (child.type !== "object_reference") continue
        this.addTableEdge(source, child, localCtes, state)
      }
    }
    for (const merge of this.descendants(node, "keyword_merge")) {
      void merge
    }
    this.processInstantiations(node, source, state)
  }

  /**
   * `ROW(...)::my_composite` — a value BUILT for a named type.
   *
   * PostgreSQL implements a composite cast as a call to that type's constructor,
   * so this is the one place SQL constructs an instance of a declared type, and it
   * is what the ontology's `instantiates` names. Measured over the 1,460-file
   * census: 4,406 `cast` nodes, of which only those carrying a `custom_type`
   * FIELD name a user type at all (a builtin target such as `::integer` is a bare
   * anonymous token), and of those the ones whose VALUE side is a constructor
   * rather than a pre-existing value are the construction events.
   *
   * Two guards, and both were arrived at by discarding a wrong answer:
   *
   *   - the value side must CONSTRUCT. `x::my_enum` and `col::my_type` convert a
   *     value that already exists; publishing those would assert an object was
   *     created where none was. A `cast` whose left side is an ERROR is also
   *     skipped: DuckDB's `[a+b, …]::vec4` parses as `ERROR :: type` because the
   *     grammar cannot read a bracketed array literal, so the shape is a damaged
   *     parse and not a construction the analyzer can vouch for.
   *   - the type name must not be a keyword or a builtin. DuckDB's
   *     `CAST(ROW(x) AS ROW(a INT, b INT))` puts the literal word `ROW` in the
   *     same `custom_type` field, and 67 casts corpus-wide target a name no file
   *     declares. Those stay external names, which is what they are.
   *
   * The target may be declared in another file — a composite type is usually
   * declared once and constructed from many migrations — so an unresolved target
   * is the normal case for this type and is reported as such rather than
   * suppressed. `evidenceClass` is `structural` because the constructor and the
   * type name are both in grammar-mandated positions; nothing here is a name
   * match.
   */
  /**
   * The names of the `cte` nodes the given node is INSIDE, nearest first.
   *
   * A CTE's own name is bound inside its own body — that is what makes
   * `WITH RECURSIVE t AS (… FROM t …)` work — so every reference inside that body
   * has to see it. The nodes naming it are ANCESTORS of the reference and
   * DESCENDANTS of nothing the reference owns, which is why a scope computed from
   * `descendants(reference, "cte")` or `descendants(enclosingStatement, "cte")`
   * cannot contain it. Only the chain from the node to the root does.
   *
   * Bounded by construction: it is one pass up the parent chain and it collects a
   * node's own name, so it cannot pick up a name a later sibling CTE declared.
   */
  private ancestorCteNames(node: Node, state: ParseState): string[] {
    const names: string[] = []
    for (let a = node.parent; a; a = a.parent) {
      if (a.type !== "cte") continue
      const nm = this.firstIdentifier(a, state)
      if (nm) names.push(this.identifierName(nm, state))
    }
    return names
  }

  /**
   * THE CTE SCOPE of a node, which is two sets and neither of them is
   * `descendants(node, "cte")`.
   *
   * SQL's rule is that a WITH list's names are visible to every LATER item in the
   * list and to the main query — not only inside the item that declares them. So:
   *
   *   WITH aoc5_input(i) AS (…), lines(y,line) AS (… FROM aoc5_input …),
   *        rules(b,a) AS (… FROM lines …), updates(y,x,v) AS (… FROM lines …)
   *   SELECT … FROM updates;
   *
   * `updates`' body reads `lines`, a SIBLING CTE. Both the per-node set and the
   * sweep's `ancestorStatement` set miss it: the body is its own `statement`, its
   * subtree holds no `cte`, and the node that names `lines` is neither an ancestor
   * nor a descendant of the reference. Measured over the grown corpus, this leaked
   * 32 `uses` edges across 16 DuckDB benchmark files — the same wrong output as
   * pass 1's CTE leak, reached through a third entry point.
   *
   * The two sets that do settle it:
   *
   *   1. every `cte` under the OUTERMOST enclosing `statement`, which is the WITH
   *      list the body belongs to — siblings included;
   *   2. the `cte` names on the ANCESTOR CHAIN, which is what a CTE's own body
   *      needs and is the only set that can see the node naming it.
   *
   * WHY THE OUTERMOST statement and not the nearest. Two `WITH` lists in one file
   * are two scopes, and a name from the first must not shadow a table in the
   * second. The outermost enclosing `statement` is exactly one WITH list.
   *
   * WHY A WIDER SCOPE WAS TRIED AND REVERTED, since this is the third attempt.
   * `ParseState.localCtes`'s field comment records an ancestor walk that collected
   * everything under the with-clause and shadowed real tables outside its actual
   * scope. That version walked ancestors and kept DESCENDANTS of each — which
   * re-reaches the same set this one does, but from the wrong root when the
   * reference is in the OUTER query: it pulled in a WITH list belonging to a
   * function body further up the file. Anchoring on the outermost statement of the
   * reference itself removes that, because a reference in the outer query has that
   * outer query as its own outermost statement. `sqld5` and `sqld14` pin both
   * directions.
   */
  private cteScope(node: Node, state: ParseState): Set<string> {
    let outermost: Node = node
    for (let a = node.parent; a; a = a.parent) if (a.type === "statement") outermost = a
    const scope = new Set<string>()
    const collect = (from: Node) => {
      for (const cte of this.descendants(from, "cte")) {
        const nm = this.firstIdentifier(cte, state)
        if (nm) scope.add(this.identifierName(nm, state))
      }
    }
    collect(outermost)
    if (outermost !== node) collect(node)
    // The WITH LIST this node belongs to, read as the node's parent's own subtree.
    //
    // Both rules above can miss it, and the measured case needs this one:
    // `duckdb/benchmark/aoc24/queries/day05.sql` has its whole `WITH RECURSIVE`
    // list inside an ERROR node — 34 unparseable regions in 1,428 lines — so the
    // six `cte` nodes are SIBLINGS of each other under that ERROR and the ERROR's
    // parent is `program`. There is no `statement` ancestor to anchor on, the node
    // itself is a `cte` whose subtree holds no other `cte`, and the parent chain
    // holds none either: all three sets come back empty, and 5 `uses` edges were
    // published naming CTE aliases as tables.
    //
    // It is gated on the node BEING a `cte` or being directly inside one. An
    // ungated `collect(node.parent)` would also reach a `WITH` list in a SIBLING
    // sub-statement of a plpgsql body, which is a different scope.
    if (node.type === "cte" || node.parent?.type === "cte") {
      let listRoot = node.parent
      if (listRoot?.type === "cte") listRoot = listRoot.parent
      if (listRoot) collect(listRoot)
    }
    for (const name of this.ancestorCteNames(node, state)) scope.add(name)
    return scope
  }

  private processInstantiations(node: Node, source: string, state: ParseState): void {
    for (const cast of this.descendants(node, "cast")) {
      const target = cast.childForFieldName?.("custom_type") as Node | null
      if (!target) continue
      const name = this.referenceLeaf(target, state)
      if (!name) continue
      const lowered = name.toLowerCase()
      if (SQL_KEYWORDS.has(lowered) || SQL_BUILTINS.has(lowered)) {
        state.ambiguity.keywordTargetsSuppressed++
        continue
      }
      let value: Node | null = null
      for (let i = 0; i < cast.childCount; i++) {
        const child = cast.child(i)
        if (!child) continue
        if (child.type === "::") break
        if (child.isNamed) value = child
      }
      if (!value || value.hasError) continue
      if (!this.constructsAValue(value)) continue
      this.addRelationship(ASTEngine.RelationshipType.Instantiates, source, name, state, {
        operation: "cast",
        construction: true,
        constructor: value.type,
      })
      state.ambiguity.instantiationsEmitted++
    }
  }

  /**
   * Is this expression BUILDING a value, rather than naming one?
   *
   * `ROW(1,2)` is the grammar's `invocation` whose callee is the bare word `ROW`,
   * and that callee name is the discriminator: `nextval('s')::bigint` is also an
   * `invocation` and is a conversion. `('a', 2)` and `ARRAY[...]` are `list` /
   * `array`, which cannot be anything but a constructed collection. Anything else
   * — a `field`, a `parameter`, a bare `literal`, a `parenthesized_expression`
   * wrapping a column — is a value that already existed.
   */
  private constructsAValue(node: Node): boolean {
    if (CONSTRUCTOR_VALUE_NODES.has(node.type)) return true
    if (node.type === "invocation") {
      const callee = this.directChild(node, "object_reference")
      const nameNode = callee ? this.referenceNameNode(callee) : this.firstIdentifier(node)
      return nameNode?.text.toLowerCase() === "row"
    }
    return false
  }

  private addTableEdge(source: string, object: Node, localCtes: Set<string>, state: ParseState): void {
    const parts = this.referenceParts(object, state)
    if (parts.length === 0) return
    const leaf = parts[parts.length - 1]
    if (parts.length === 1 && (localCtes.has(leaf) || state.localCtes.has(leaf))) return
    // ONE quoted leaf means the whole name was quoted, so a dot inside it belongs to the name.
    // `classifyExternalTarget` needs that fact to keep from reading the part before the dot as
    // a schema, and the metadata is the carrier so a call site cannot forget it — the same
    // reasoning `memberKind` is carried for, below.
    //
    // It is `wholeQuotedReferenceName`, and NOT the node-type test this replaced. Measured:
    // the inline `referenceNameNode(object)?.type === "literal"` was FALSE for every quoted
    // name in this position, because the grammar gives an `identifier` whose TEXT carries the
    // quotes — `FROM "vault.secret"` is `object_reference(identifier("\"vault.secret\""))`, and
    // there is no `literal` leaf at all. So the flag was never set, `classifyExternalTarget` ran
    // with its third argument `false` on every edge, and `"vault.secret"` kept the `platform`
    // label. An A/B over `parseFile` on the five spellings measured identical output before and
    // after the node-type version: a change that cannot fire is not a fix.
    const wholeQuoted = this.wholeQuotedReferenceName(object, parts.length)
    this.addRelationship(ASTEngine.RelationshipType.Uses, source, leaf, state, {
      tableReference: true,
      ...(parts.length > 1 ? { qualified: parts.join(".") } : {}),
      ...(wholeQuoted ? { quotedName: true } : {}),
    })
  }

  /**
   * Call edges, one per `invocation` the grammar actually recognised.
   *
   * An `invocation` node whose OWN subtree carries an ERROR is skipped, and that
   * test is the whole fix. Error recovery will synthesise an `invocation` whose
   * callee slot holds whatever token it happened to reach, and the measured case
   * is a PL/pgSQL cursor loop:
   *
   *   CREATE OR REPLACE FUNCTION _drop_all_policies(p_table TEXT) … AS $$
   *   DECLARE r RECORD;
   *   BEGIN
   *     FOR r IN SELECT policyname FROM pg_policies WHERE … LOOP   -- unparseable
   *       EXECUTE format('DROP POLICY … %I', r.policyname, p_table);
   *   END LOOP;
   *   END; $$ LANGUAGE plpgsql;
   *
   * parses the `FOR … LOOP` as `invocation( object_reference("p_table"),
   * ERROR("LOOP EXECUTE format"), term, term, term )` — so the first
   * object_reference child, which the callee is read from, is the function's own
   * PARAMETER, and the analyzer published `calls _drop_all_policies -> p_table`:
   * a call into a variable. Five such edges measured on the corpus, one per
   * migration that writes this shape.
   *
   * Per-node `hasError` is the right granularity: a clean invocation beside a
   * damaged sibling is unaffected, so no real call is lost, and it is a property
   * of the tree rather than a guess about the text. The suppression is counted in
   * `ambiguity.recoveryCallsSuppressed` so it is visible rather than silent.
   */
  private processCalls(node: Node, source: string, state: ParseState): void {
    for (const invocation of this.descendants(node, "invocation")) {
      if (invocation.hasError) {
        state.ambiguity.recoveryCallsSuppressed++
        continue
      }
      const object = this.directChild(invocation, "object_reference")
      const target = object ? this.referenceLeaf(object, state) : ""
      if (!target) continue
      if (SQL_KEYWORDS.has(target.toLowerCase())) {
        state.ambiguity.keywordTargetsSuppressed++
        continue
      }
      if (SQL_BUILTINS.has(target.toLowerCase())) {
        state.ambiguity.builtinCallsSuppressed++
        continue
      }
      // The qualification travels with the edge, and pass 2 is why: this call site
      // passed no metadata at all, so `evidenceClassFor`'s `reference_qualified`
      // arm read an always-undefined field and `calls` could NEVER reach that tier.
      // A corpus measurement found the arm unreachable and the tier under-claimed:
      // every `schema.func(…)` in the corpus was published as `usage_contextual`,
      // which is the honest label for `my_func(1)` and a wrong one for a reference
      // that names its schema. `addTableEdge` already passed `qualified` for the
      // same reason; the two call sites now agree.
      const parts = object ? this.referenceParts(object, state) : []
      // The same quoted-single-identifier fact `addTableEdge` carries, through the same helper,
      // for the same reason: a dot in `"vault.decrypt"` is part of the callee's name, and reading
      // it as a schema gave a project function a `platform` label. Measured: this site is
      // DOUBLE the exposure, because one `vault.decrypt()` inside a routine body emitted the
      // edge twice (two call shapes, one name) — the mislabel is counted twice per function.
      const wholeQuoted = object ? this.wholeQuotedReferenceName(object, parts.length) : false
      this.addRelationship(ASTEngine.RelationshipType.Calls, source, target, state, {
        ...(parts.length > 1 ? { qualified: parts.join(".") } : {}),
        ...(wholeQuoted ? { quotedName: true } : {}),
      })
    }
  }

  private recordTableTarget(node: Node, type: "uses" | "references", operation: string, state: ParseState): void {
    const object = this.firstDescendant(node, "object_reference")
    if (!object) return
    const target = this.referenceLeaf(object, state)
    if (!target) return
    const parts = this.referenceParts(object, state)
    this.addRelationship(type === "uses" ? ASTEngine.RelationshipType.Uses : ASTEngine.RelationshipType.References, state.fileModuleName, target, state, {
      operation,
      tableReference: true,
      ...(parts.length > 1 ? { qualified: parts.join(".") } : {}),
    })
  }

  /**
   * The `object_reference` node whose leaf is the DML statement's own target, or
   * `null` when the shape does not have one. Split out of `dmlTarget` so the CALLER
   * can read the reference's parts and not only its leaf: a bare leaf throws away
   * the qualification, which is the whole content of `INSERT INTO app.t`.
   */
  private dmlTargetNode(node: Node): Node | null {
    if (node.type === "insert") return this.directChild(node, "object_reference")
    if (node.type === "update") {
      const relation = this.directChild(node, "relation")
      return relation ? this.directChild(relation, "object_reference") : this.firstDescendant(node, "object_reference")
    }
    if (node.type === "delete") {
      const scope = node.parent?.type === "statement" ? node.parent : node
      return this.directChild(scope, "from") ? this.firstDescendant(this.directChild(scope, "from")!, "object_reference") : this.firstDescendant(scope, "object_reference")
    }
    return this.firstDescendant(node, "object_reference")
  }

  private dmlTarget(node: Node, state: ParseState): string | undefined {
    const object = this.dmlTargetNode(node)
    return object ? this.referenceLeaf(object, state) : undefined
  }

  // ---------------------------------------------------------------- symbols / edges

  private createSymbol(
    name: string,
    kind: ASTEngine.SymbolKind,
    node: Node,
    parent: SqlSymbol | null,
    state: ParseState,
    metadata: Record<string, any> = {},
    extra: Partial<SqlSymbol> = {},
  ): SqlSymbol {
    // File coordinates, for the same reason `markDeclaration` uses them: the resync
    // and EXECUTE-literal passes hand this function nodes from a re-parsed SLICE,
    // and a slice-local `startIndex` collides with an offset the main pass already
    // consumed. The consequence was a real missing symbol — the declaration the
    // EXECUTE pass recovers was treated as a duplicate of an unrelated one at the
    // same slice-local offset and dropped.
    const identity = `${node.startIndex + state.slice.byteOffset}:${kind}:${name}:${parent?.name ?? ""}`
    if (state.symbolKeys.has(identity)) {
      return state.symbols.find((s) => s.name === name && s.kind === kind && s.ownerName === parent?.name) ?? this.placeholder(name, kind, parent)
    }
    state.symbolKeys.add(identity)
    const symbol: SqlSymbol = {
      name,
      kind,
      range: this.range(node, state),
      parentId: parent ? `${parent.id}.${name}` : undefined,
      ownerName: parent?.name,
      ownerKind: parent?.kind,
      parent: parent?.name,
      metadata,
      ...extra,
    }
    /**
     * `id` was `parentId ?? name`, so `CREATE TABLE a.t` and `CREATE TABLE b.t`
     * both got id `t` — duplicate ids silently drop nodes from id-keyed graph
     * consumers and conflate two distinct declarations (the RSD3 class the M14
     * fixture lane can already pin). A top-level id that is already taken by a
     * different declaration gets a discriminator.
     */
    let id = symbol.parentId ?? name
    const seen = state.idCounts.get(id) ?? 0
    state.idCounts.set(id, seen + 1)
    if (seen > 0) id = `${id}#${seen + 1}`
    symbol.id = id
    state.symbols.push(symbol)
    state.symbolNames.add(name)
    /**
     * `memberKind` — why a containment edge carries the member's kind, which is a fact about the
     * GRAPH rather than about SQL.
     *
     * A `contains` edge names its member by BARE NAME, and SQL's naming conventions make bare names
     * collide constantly: `CREATE TABLE t (scope_id int)` beside `CREATE INDEX scope_id ON t(...)`
     * is ordinary, and on the boundary migration corpus **100 of 11,305 `contains` edges** name two
     * declarations that share a name AND an owner, distinguished only by kind (51 of the 100 are
     * `constant`+`property`, i.e. index against column).
     *
     * `src/lsp/impact.ts` obtains reverse edges by scanning outgoing edges and matching targets, so
     * an edge whose target names two declarations is an incoming edge attributed to one of them by a
     * rule nobody chose. The information needed to disambiguate is already on the member symbol —
     * `ownerName` and `kind` — but a consumer that only reads the edge cannot see it.
     *
     * `memberKind` closes that, and it is the minimum that does: combined with the edge's existing
     * SOURCE (the owner) it is the pair a consumer needs, so no schema change and no stored inbound
     * edge is required. Measured on the same corpus (`pass3-incoming.mts`): bare name alone resolves
     * 9,374 of 11,305 (82.9 %), (name, owner) within the file resolves 11,204 (99.1 %), and this key
     * is what carries the last 100.
     *
     * Deliberately NOT added: the owner's name. The edge's source already IS the owner, and
     * duplicating it would grow every containment edge to carry a fact the consumer can read.
     */
    // `symbol.range.startLine` is the member's OWN declaration line — the same value `range(node, state)`
    // computed for the symbol four lines up, so the edge and the symbol it names agree on position.
    if (parent) this.addRelationship(ASTEngine.RelationshipType.Contains, parent.name, name, state, { memberKind: symbol.kind }, symbol.range.startLine, parent.id, symbol.id)
    return symbol
  }

  /**
   * A symbol of this name and kind already emitted in this file, if any.
   *
   * Used to attach a member to an owner that is declared as a SIBLING statement.
   * `createSymbol` returns a `placeholder` when its identity key is taken, so an
   * index declared after its table already resolves through the ordinary path; this
   * covers the other order, where the index arrives first.
   */
  private existingSymbol(name: string, kind: ASTEngine.SymbolKind, state: ParseState): SqlSymbol | undefined {
    return state.symbols.find((s) => s.name === name && s.kind === kind)
  }

  private placeholder(name: string, kind: ASTEngine.SymbolKind, parent: SqlSymbol | null): SqlSymbol {
    return {
      name,
      kind,
      id: parent ? `${parent.id}.${name}` : name,
      range: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 1, startIndex: 0, endIndex: 0 },
      ownerName: parent?.name,
      metadata: {},
    }
  }

  private addRelationship(
    type: ASTEngine.RelationshipType,
    source: string,
    target: string,
    state: ParseState,
    metadata: Record<string, any> = {},
    /**
     * The MEMBER's own declaration line.
     *
     * Optional in the parameter list so existing call sites keep compiling, but see the note at the
     * push below: an edge without it cannot be navigated to, and the fleet's only exact binding
     * test cannot see it. Every `contains` call site should pass one.
     */
    line?: number,
    /**
     * The OWNER's and the MEMBER's declaration ids, for the self-containment test.
     *
     * A SELF-CONTAINMENT is a declaration containing ITSELF. Two DECLARATIONS that share a NAME are
     * not that — a table `keyword` and its column `keyword` are two declarations, two kinds, two ids —
     * and the bare-name test could not tell them apart, so it DROPPED the containment edge and with it
     * the member's containment fact. The column then is not in its table's shape, which every
     * consumer that reads a table's members loses.
     *
     * MEASURED, whole admitted population, 2,125 files / 202 repos / 199 symlinked dirs followed
     * (`script/m14/sql-same-name-containment.ts` → `validation/m14/measurements/sql-same-name-containment.json`):
     * **4 sites in 2 files over 2 repos** — `cloogle.org/db/install.sql` L12 (a column `useragent` of
     * a table `useragent`) and `duckdb/benchmark/imdb_plan_cost/init/schema.sql` L81 / L134 / L159
     * (columns `keyword`, `name` and `title` of tables of the same names). The DIFFERENTIAL measured
     * one of them as a MISSING row — a truth the analyzer does not publish.
     *
     * The ids ARE the declarations' own: a table's id is its name and a column's id is
     * `<table id>.<column name>`, so a same-named column's id is NEVER the table's id. Where a call
     * site cannot supply both ids the bare-name test still applies, so the original protection is
     * kept wherever it was doing real work.
     */
    ownerId?: string,
    memberId?: string,
  ): void {
    if (!source || !target) return
    if (type === ASTEngine.RelationshipType.Contains) {
      if (ownerId !== undefined && memberId !== undefined) {
        if (ownerId === memberId) return
      } else if (source === target) {
        // The name test still fires where the call site could not supply both ids. IT IS COUNTED,
        // because a suppression nobody can see is a number nobody can audit.
        state.ambiguity.sameNameContainmentSuppressed++
        return
      }
    }
    // A reserved word is never a table and never a function. Guarded here as
    // well as at the call site so an ERROR-recovery keyword cannot reach the
    // graph from any path.
    if (SQL_KEYWORDS.has(target.toLowerCase()) && !state.symbolNames.has(target)) {
      state.ambiguity.keywordTargetsSuppressed++
      return
    }
    // Classify a target that is a real PostgreSQL or platform object rather than
    // something this project declares.
    //
    // WHY THE EDGE IS KEPT AND LABELLED rather than dropped. `GRANT … ON SCHEMA
    // public` genuinely references PostgreSQL's implicit `public` schema, and
    // `information_schema.columns` genuinely is a table. Dropping those edges
    // would lose a true fact about the file; leaving them bare makes an
    // UNRESOLVED edge that a consumer — including an AI agent reading this
    // graph — can only interpret as "the project declares this and the analyzer
    // missed it", which is the wrong conclusion and the one that invites a
    // hallucination. Measured on ProxiCall: of 12,462 edges, 12,306 resolve
    // (98.7%) and the 156 that do not are 63 PostgreSQL catalog reads, 9
    // information_schema names, 6 references to the implicit `public` schema,
    // 38 whose declaration is in a file the grammar cannot parse, and about 40
    // genuinely dangling. Not one of the 156 is a fabricated edge.
    //
    // The label is therefore the deliverable: `external` says the target is
    // outside the project by construction, which is a DIFFERENT statement from
    // "unresolved", and only the remainder is a real gap.
    // The edge target is frequently the BARE TAIL of a qualified reference
    // (`vault.decrypted_secrets` -> `decrypted_secrets`), so classification has
    // to look at the qualified name the metadata carries as well, or a platform
    // object is read as a project table.
    let externalKind = classifyExternalTarget(
      target,
      metadata.qualified as string | undefined,
      metadata.quotedName === true,
    )
    /**
     * A CALL WHOSE CALLEE A SQL ENGINE OR A STOCK EXTENSION PROVIDES, and which THIS FILE does
     * not declare. See `SQL_PROVIDED_FUNCTIONS` for the vocabulary, the claim, and what is
     * deliberately outside it.
     *
     * The `state.symbolNames` guard is the analyzer's, not the arbiter's, and it is the half the
     * arbiter cannot supply: a per-file claim cannot be refuted by ANOTHER file's declaration
     * (`incoming-rule.ts`'s `ownFileSilent`), so an edge whose own file declares the callee must
     * never be labelled external by this lane.
     */
    if (
      !externalKind
      && type === ASTEngine.RelationshipType.Calls
      && !state.symbolNames.has(target)
      && SQL_PROVIDED_FUNCTIONS.has(target.toLowerCase())
    ) {
      externalKind = "providedFunction"
      state.ambiguity.providedFunctionCallsMarked++
    }
    if (externalKind && !state.externalTargets) {
      state.externalTargets = { postgresCatalog: 0, informationSchema: 0, implicitSchema: 0, platform: 0, providedFunction: 0 }
    }
    if (externalKind) {
      state.externalTargets![externalKind]++
      metadata = { ...metadata, external: externalKind }
      /**
       * THE ARBITER CANNOT READ THE LINE ABOVE, and this is the half of the
       * classification it can.
       *
       * `script/m14/incoming-rule.ts` accepts an external claim only when a key in
       * its `EXTERNAL_KEYS` is `=== true`. `external` IS one of those keys, but this
       * lane writes a KIND into it (`"pg_class"` -> the string `"postgresCatalog"`),
       * so `isMarkedExternal` reads the edge as unmarked and the incoming gate
       * reports it as a plain `unresolved` gap even though the analyzer said what it
       * was. MEASURED over the 1,526-file pooled census: of 191 not-resolved edges
       * carrying `metadata.external`, 6 were valued `true` (the `CREATE EXTENSION`
       * imports arm) and **185 were kind strings the arbiter cannot see** —
       * `postgresCatalog` 125, `informationSchema` 52, `platform` 8. Marking all 185
       * would verify 0 and REFUTE 0 (none has an identifier-shaped owner to look up),
       * so the claim cannot be checked either way by the population.
       *
       * ONLY `postgresCatalog` IS MARKED, and the reason is that it is the one arm
       * where the claim is a documented fact about the LANGUAGE rather than a guess
       * about a name. PostgreSQL's own schema chapter: "`pg_catalog` is always
       * effectively part of the search path. If it is not named explicitly in the
       * path then it is implicitly searched BEFORE searching the path's schemas",
       * and "with the default search path, an unqualified reference to your table
       * name would then be resolved as the system table instead". So an unqualified
       * `pg_class` denotes the system catalog and cannot denote a project table,
       * whatever the project declares. `informationSchema` is NOT marked because its
       * bare-name arm is a list of ordinary words (`tables` 20, `columns` 13,
       * `views` 6, `table_constraints` 9) and a project table with one of those names
       * is reachable by search-path order; `platform` is NOT marked because it fires
       * on helper FUNCTION names (`algorithm_sign` 4, `url_decode` 3, `encrypt_pass`
       * 1) whose owning schema is not part of the target string. Both stay
       * `unresolved` and are counted in the spec rather than excused here.
       */
      if (externalKind === "postgresCatalog") {
        metadata = { ...metadata, external: externalKind, isExternal: true }
        state.ambiguity.pgCatalogMarkedExternal++
      }
      /**
       * THE SECOND MARKED ARM, and the rule for what may be marked is the arbiter's own
       * (`incoming-rule.ts:56`, "An edge must opt in, per key, and the key must mean the same
       * thing fleet-wide or the number is not comparable between lanes"): a KIND is marked only
       * where the claim is a documented fact about the LANGUAGE or the ENGINE rather than a guess
       * about a name. `informationSchema`, `platform` and `implicitSchema` stay UNMARKED for the
       * reason the block above states — their bare-name arm is a list of ordinary words
       * (`tables`, `columns`, `views`) that a project table may legitimately carry, so the claim
       * "external" is not one this lane can make about the EDGE'S TARGET STRING.
       *
       * `providedFunction` passes that test where they fail: the name itself is a function the
       * engine or a stock extension installs, the edge's own file does not declare it (guarded at
       * the classification site), and a project that DOES declare it never reaches this branch,
       * because the claim is consulted only at zero declarations.
       */
      if (externalKind === "providedFunction") {
        metadata = { ...metadata, external: externalKind, isExternal: true }
      }
    }
    // The dedup key, and why `memberKind` is part of the IDENTITY rather than only of the payload.
    //
    // A (type, source, target) key cannot represent two DIFFERENT declarations that share a name
    // under one owner, and SQL makes that ordinary: `CREATE TABLE t (scope_id int)` beside
    // `CREATE INDEX scope_id ON t (...)` is legal, and phpMyAdmin's `resources/sql/create_tables.sql`
    // writes `UNIQUE KEY `db_name` (`db_name`, `table_name`)` — an index named after one of its own
    // columns. Both produce `contains t -> scope_id`, so the second was silently DROPPED: that index
    // had no containment edge at all. Carrying `memberKind` in the payload alone would have made it
    // worse rather than better, because the surviving edge's key would still claim to be the only
    // fact about that name.
    //
    // Two edges with the same source and target and DIFFERENT members are two true facts, not a
    // duplicate, so the disambiguator belongs in the identity. Read off the metadata rather than
    // threaded through as a parameter, so a call site cannot forget it: a `contains` edge that does
    // not say which kind of member it means has not said what it is about.
    //
    // Read from `metadata` BEFORE the `external` spread above can add keys, and only `memberKind`
    // participates — every other type's key is unchanged, which is what keeps this from re-opening
    // the `uses`-vs-`references` merge behaviour the operations-metadata branch below relies on.
    const key = `${type}\u0000${source}\u0000${target}\u0000${metadata.memberKind ?? ""}`
    const existing = state.relationshipsByKey.get(key)
    if (existing) {
      if (metadata.operation) {
        const operations = Array.isArray(existing.metadata?.operations)
          ? existing.metadata.operations
          : existing.metadata?.operation
            ? [existing.metadata.operation]
            : []
        if (!operations.includes(metadata.operation)) {
          existing.metadata = { ...existing.metadata, operations: [...operations, metadata.operation] }
        }
      }
      return
    }
    state.relationshipKeys.add(key)
    /**
     * `line` / `line_number` ARE SET HERE, AND THEIR ABSENCE WAS A MEASURED DEFECT — not a styling
     * gap and not a test artefact.
     *
     * `real-makefile-analyzer.ts:126` states the rule and this analyzer did not follow it: an edge's
     * position is a PRODUCT field. The indexer stores it, and the address surfaces
     * (`src/intelligence/graph/line-address.ts`) serve call-site positions from it, so **an edge
     * with no line cannot be navigated TO**. Every relationship this analyzer emitted carried
     * neither `line` nor `line_number`.
     *
     * The cost was measured on the fleet's own exact binding test. `incoming-gate.ts:583` names
     * `contains` and `exports` as the only types whose edge line IS the target symbol's own start
     * line, and `classifyIntent` (`:584-597`) returns `intended` only when `line !== null`. With no
     * line stored that branch was UNREACHABLE, so all 12,132 of this lane's `contains` edges read
     * `sameFileUnproven` and the lane scored **0.0% intended against a fleet at 96.4%**.
     *
     * That reading looked like 12,132 wrong bindings. It was 12,132 MISSING LINES. The bindings
     * themselves were never in question: on the same population `arbitraryTwin` was 0 and
     * `noDeclaration` was 0, i.e. every target had a declaration in the edge's own file.
     */
    const relationship = {
      type, source, target, confidence: 1, weight: 1,
      ...(line !== undefined ? { line, line_number: line } : {}),
      metadata: { ...metadata, evidenceClass: metadata.evidenceClass ?? this.evidenceClassFor(type, metadata) },
    }
    state.relationshipsByKey.set(key, relationship)
    state.relationships.push(relationship)
  }

  /**
   * The tier an emitted edge was actually derived at.
   *
   * WHY THIS EXISTS, and what it cost to be missing. Until this mapping existed
   * every edge this analyzer emitted carried `confidence: 1` and NO
   * `evidenceClass` at all — so the honesty contract's §4 requirement, that the
   * heuristic/deterministic ratio be a queryable NUMBER, was not answerable for
   * this lane: the census reported `evidenceClass` absent on 22,073 of 22,073
   * edges, which reads as "no heuristics" and in fact means "nothing recorded".
   * A field that is absent is not the same claim as a field that is uniformly
   * `structural`, and only one of them is true.
   *
   * The tiers, and why each edge lands where it does:
   *
   *   structural          the fact is in a grammar-mandated position. Every
   *                       `contains` (an owner and a member the grammar nested
   *                       it under), every `imports` (a `psql_meta_command`
   *                       token naming a file), every `overrides` (an
   *                       `OR REPLACE` on a name this file declared), every
   *                       `instantiates` (a `cast` whose `custom_type` FIELD is
   *                       the type), and every `references` — the FK target sits
   *                       after `keyword_references`, the trigger's table after
   *                       `keyword_on`, the policy's table after `keyword_on`,
   *                       GRANT/REVOKE's object is the statement's own
   *                       `object_reference`. Each of those is a fixed slot, not a
   *                       name match.
   *   usage_contextual    the name sits in a bare name slot with nothing around
   *                       it to corroborate: a `uses` edge from a `from`/`relation`
   *                       clause (the relation may be a CTE, which is why the CTE
   *                       guard exists), and a `calls` edge whose callee is an
   *                       UNQUALIFIED `invocation` — `my_func(1)`, which the
   *                       grammar has told us is a call and not which `my_func`
   *                       among the schemas resolves it.
   *   reference_qualified the name was read through a QUALIFIED reference, which
   *                       is the one case that carries its own disambiguation:
   *                       `schema.func(...)` names one object by construction.
   *
   * `confidence` stays 1 for all of them, and that is now a claim rather than an
   * omission: no edge this analyzer emits is a guess about a NAME. Where the
   * analyzer genuinely cannot tell — a target it labels `external`, a
   * concatenation fragment whose identifier is computed at run time — the edge is
   * not emitted at all, and the suppression is counted in `ambiguity` instead.
   */
  private evidenceClassFor(type: ASTEngine.RelationshipType, metadata: Record<string, any>): string {
    switch (type) {
      case ASTEngine.RelationshipType.Imports:
        return "import_based"
      case ASTEngine.RelationshipType.Calls:
      case ASTEngine.RelationshipType.Uses:
        // ONE rule for both, because pass 2 found the two arms disagreed: `Calls`
        // consulted `metadata.qualified` and `Uses` hardcoded `usage_contextual`,
        // while `addTableEdge` — which emits every `uses` edge — has passed
        // `qualified` since it was written. So a `uses` edge derived from
        // `FROM app.users` carried the qualification in metadata and was still
        // labelled as if nothing disambiguated it. `reference_qualified` means the
        // name was read through a reference that names its own schema, which is a
        // stronger claim than a bare slot and the tier exists for it.
        return metadata.qualified ? "reference_qualified" : "usage_contextual"
      case ASTEngine.RelationshipType.Contains:
      case ASTEngine.RelationshipType.References:
      case ASTEngine.RelationshipType.Extends:
      case ASTEngine.RelationshipType.Implements:
      case ASTEngine.RelationshipType.Exports:
      case ASTEngine.RelationshipType.Overrides:
      case ASTEngine.RelationshipType.Instantiates:
        return "structural"
      default:
        return "structural"
    }
  }

  // ---------------------------------------------------------------- identifiers

  /**
   * An identifier's NAME, with the delimiter removed.
   *
   * Three quoting styles, three behaviours before this: `"MyTable"` kept its
   * double quotes in `name` and `id`, `` `users` `` kept its backticks, and
   * `[dbo].[Users]` had them stripped. The quotes are SQL syntax, not part of
   * the name, so they are removed here and the raw text kept in metadata.
   */
  private identifierName(node: Node, state: ParseState): string {
    const raw = node.text
    const stripped = this.stripIdentifierQuotes(raw)
    if (stripped !== raw) {
      state.ambiguity.quotedIdentifiers++
      return stripped
    }
    return raw
  }

  private stripIdentifierQuotes(value: string): string {
    if (value.length < 2) return value
    const first = value[0]
    const last = value[value.length - 1]
    if ((first === '"' && last === '"') || (first === "`" && last === "`") || (first === "[" && last === "]")) {
      const inner = value.slice(1, -1)
      // SQL escapes a quote inside a quoted identifier by doubling it.
      return first === '"' ? inner.replaceAll('""', '"') : inner
    }
    return value
  }

  /**
   * Is this reference ONE quoted identifier, so a dot inside its text belongs to the NAME?
   *
   * NOT `node.type === "literal"`, and the grammar is why. Measured:
   * `SELECT * FROM "vault.secret"` parses to `object_reference( identifier("\"vault.secret\"") )` —
   * a single `identifier` whose TEXT carries the quotes — while `SELECT * FROM vault.secret`
   * parses to `object_reference( identifier("vault"), identifier("secret") )`. So quotedness is a
   * property of the leaf's text, not of its node type, and a check on the node type reads every
   * quoted name as unqualified: it passed the fixture's positive case for the wrong reason and
   * would have left `"vault.secret"` labelled as Supabase's `vault` schema.
   *
   * `parts.length === 1` is the other half and it is what makes this safe: `"vault"."secret"` is
   * two leaves and IS qualified, so a two-part reference is never treated as a whole name.
   */
  private wholeQuotedReferenceName(node: Node, parts: number): boolean {
    if (parts !== 1) return false
    const nameNode = this.referenceNameNode(node)
    if (!nameNode) return false
    if (nameNode.type === "literal") return true
    return this.stripIdentifierQuotes(nameNode.text) !== nameNode.text
  }

  /**
   * The parts of an `object_reference`, each unquoted.
   *
   * A QUALIFIED COLUMN reference nests its table as an `object_reference` CHILD
   * rather than as a sibling identifier — this is the shape
   * `COMMENT ON COLUMN business_inventory_items.calories` produces:
   *
   *   object_reference "business_inventory_items.calories"
   *     object_reference "business_inventory_items"
   *     identifier "calories"
   *
   * so a flat identifier walk sees only `calories` and the reference resolves to
   * the COLUMN, which is how a column was published as a table dependency. When
   * the first named child is itself a reference, its parts are the prefix.
   */
  private referenceParts(node: Node, state: ParseState): string[] {
    const parts: string[] = []
    for (const child of this.namedChildren(node)) {
      if (child.type === "object_reference") {
        parts.push(...this.referenceParts(child, state))
        continue
      }
      if (child.type === "identifier" || child.type === "literal") parts.push(this.identifierName(child, state))
    }
    if (parts.length === 0) {
      for (const id of this.descendants(node, "identifier")) parts.push(this.identifierName(id, state))
    }
    return parts
  }

  private referenceNameNode(node: Node): Node | null {
    if (node.type === "identifier" || node.type === "literal") return node
    return node.childForFieldName?.("name") ?? this.lastIdentifier(node)
  }

  private lastIdentifier(node: Node): Node | null {
    const ids = this.descendants(node, "identifier")
    if (ids.length) return ids[ids.length - 1]
    const literals = this.descendants(node, "literal")
    return literals.length ? literals[literals.length - 1] : null
  }

  private referenceLeaf(node: Node | null, state: ParseState): string | undefined {
    if (!node) return undefined
    const nameNode = this.referenceNameNode(node)
    return nameNode ? this.identifierName(nameNode, state) : undefined
  }

  private referenceText(node: Node, state: ParseState): string {
    const parts = this.referenceParts(node, state)
    return parts.length ? parts.join(".") : node.text
  }

  // ---------------------------------------------------------------- metadata

  private addPattern(pattern: string, state: ParseState): void {
    state.patterns.add(pattern)
  }

  private addInsight(insight: string, state: ParseState): void {
    const list = state.metadata.architecturalInsights
    if (Array.isArray(list) && !list.includes(insight)) list.push(insight)
  }

  private bumpComplexity(node: Node, state: ParseState): void {
    const stack: Node[] = [node]
    let increment = 0
    while (stack.length) {
      const current = stack.pop()!
      if (current.type === "case" || current.type === "join" || current.type === "when_clause" || current.type === "set_operation") increment++
      for (let i = 0; i < current.namedChildCount; i++) {
        const child = current.namedChild(i)
        if (child) stack.push(child)
      }
    }
    state.metadata.cyclomaticComplexity = (state.metadata.cyclomaticComplexity ?? 1) + increment
  }

  // ---------------------------------------------------------------- traversal helpers

  private directChild(node: Node, type: string): Node | null {
    for (const child of this.namedChildren(node)) if (child.type === type) return child
    return null
  }

  /**
   * Per-parse memo for `namedChildren`, and a per-TREE document-order index for `descendants`.
   *
   * WHY THIS EXISTS, measured rather than guessed. `node --cpu-prof` on
   * `postgrest/test/io/fixtures/big_schema.sql` (392 KB, 67,508 named nodes, depth 43) put
   * **134 of 154 seconds** inside `walkDescendants` — 87 % of the whole run — against
   * `ts_parser_parse_wasm` at **0.33 s**. The grammar was never the problem; the walk was.
   * The file then crossed `engine.ts`'s 120 s analyzer timeout, returned
   * `analysisVersion: "2.0-basic-fallback"` with 0 symbols and 0 relationships, and in 2 of 3
   * solo runs. That is what made this lane's corpus total BIMODAL (see the docs page).
   *
   * The blowup is arithmetic, and it is not subtle once counted: 29,662 `descendants` calls
   * collapsed to 4,199 distinct (node, type) queries, and those 4,199 walks visited
   * **99,159,647 nodes** — 1,469 visits per node in the file. The queries sit near the root, so
   * each one rescanned a near-root subtree: the memo alone removed 85 % of the CALLS and none of
   * the COST.
   *
    * WHY AN INDEX RATHER THAN A SMALLER WALK. "Is node X of type T inside subtree S" is an
    * interval question, and tree-sitter already gives every node a byte range. So one preorder
    * walk per tree groups nodes by type in document order, and a query becomes a binary search for
    * the first node of type T at or after S's start, then a forward scan while candidates begin
    * before S's end, keeping those that also END inside it. Cost becomes proportional to the
    * matches inside the subtree rather than to the subtree — the difference between 23,617 visits
    * per query and a handful.
    *
    * WHY THE KEY IS `(node.tree, node.id)` AND NOT THE NODE OBJECT. This is the load-bearing
    * detail, and it was measured rather than assumed, because the obvious key is wrong:
    * web-tree-sitter's `unmarshalNode` ends in `new Node(...)`, so **every** property access
    * returns a FRESH wrapper. Verified directly on the wired wasm (`_ident.mts` in this lane's
    * fixtures): `rootNode === rootNode` is false, `namedChild(0) === namedChild(0)` is false, while
    * `rootNode.tree === rootNode.tree` is true and `namedChild(0).id === namedChild(0).id` is true.
    * A `WeakMap<Node, …>` therefore misses on essentially every lookup — which is exactly what a
    * first attempt did: it removed 85 % of the `descendants` CALLS and none of the COST, and an
    * index built the same way rebuilt itself **200+ times for one tree** because the root handle
    * it keyed on was a new object each time. `Node.id` is documented as unique within a tree and
    * `Node.tree` is the tree it belongs to, and both are plain fields, so together they are a
    * stable identity.
    *
    * WHY PER TREE, LAZILY. `runResync` re-parses each top-level statement into its OWN tree and
    * feeds those nodes back through `processRoot`, so there is more than one tree per parse and
    * "the" tree is not a field anyone can set — `node.tree` is what says which. The build is lazy
    * because a file that asks no subtree question should not pay for it.
    */
  private treeIndexes = new WeakMap<object, TreeIndex>()

  /** This tree's index, built on first use. One preorder walk, then O(1) thereafter. */
  private indexFor(node: Node): TreeIndex {
    const tree = node.tree as unknown as object
    const existing = this.treeIndexes.get(tree)
    if (existing) return existing
    const byType = new Map<string, Node[]>()
    const nodes = new Map<number, TreeIndexNode>()
    // Reversed pushes so the stack pops left to right: document order, which is what makes
    // `byType` sorted by startIndex and therefore binary-searchable.
    const stack: { node: Node; depth: number }[] = [{ node: node.tree.rootNode as unknown as Node, depth: 0 }]
    while (stack.length) {
      const { node: current, depth } = stack.pop()!
      // One `namedChildCount` and one `namedChild(i)` per node — the floor for touching a tree
      // once — and the children are kept, so `namedChildren` never asks again.
      const count = current.namedChildCount
      const children: Node[] = []
      for (let i = 0; i < count; i++) {
        const child = current.namedChild(i)
        if (child) children.push(child)
      }
      const entry = nodes.get(current.id)
      if (entry) { entry.children = children; entry.depth = depth }
      else nodes.set(current.id, { children, depth })
      const bucket = byType.get(current.type)
      if (bucket) bucket.push(current)
      else byType.set(current.type, [current])
      for (let i = children.length - 1; i >= 0; i--) stack.push({ node: children[i], depth: depth + 1 })
    }
    const index: TreeIndex = { byType, nodes }
    this.treeIndexes.set(tree, index)
    return index
  }


  private firstIdentifier(node: Node | null, state?: ParseState): Node | null {
    if (!node) return null
    void state
    const ids = this.descendants(node, "identifier")
    if (ids.length) return ids[0]
    const literals = this.descendants(node, "literal")
    return literals.length ? literals[0] : null
  }

  private containsChildType(node: Node, type: string): boolean {
    if (node.type === type) return true
    for (const child of this.namedChildren(node)) if (this.containsChildType(child, type)) return true
    return false
  }

  /**
   * An index's key columns, in source order.
   *
   * `index_fields` holds a list of `field` nodes, each of which names its column
   * in a FIELD (`column` for a plain name, `function` for an expression) and
   * carries the name as a child — an `identifier` when unquoted, a `literal` when
   * quoted. Collecting `identifier` descendants alone therefore dropped every
   * quoted index column (`ON t ("b")` reported `[]`) and, on an expression
   * column, reported the expression's ARGUMENT rather than the expression.
   * Read the `field`'s own `column` field first, and its `function` text second,
   * because both are what the writer of the index meant.
   */
  private identifierTexts(node: Node | null, state: ParseState): string[] {
    if (!node) return []
    const out: string[] = []
    for (const field of this.namedChildren(node)) {
      if (field.type !== "field") continue
      const column = field.childForFieldName?.("column")
      if (column) { out.push(this.identifierName(column, state)); continue }
      const fn = field.childForFieldName?.("function")
      if (fn) { out.push(fn.text); continue }
      const leaf = this.firstIdentifier(field, state)
      if (leaf) out.push(this.identifierName(leaf, state))
    }
    return out
  }

  private literalTexts(node: Node | null): string[] {
    return node ? this.descendants(node, "literal").map((n) => n.text) : []
  }

  private containsType(node: Node, type: string): boolean {
    return this.findDescendant(node, type) !== null
  }

  /**
   * The first descendant of `type` in DOCUMENT order, or null.
   *
   * Same order `descendants` produces — children pushed in reverse so the stack pops left to
   * right — but it STOPS at the first match. `descendants(node, type)[0]` walked the entire
   * subtree and then threw all but one node away, and `containsType` above did the same to ask
   * a yes/no question; both were hot enough to show in the profile.
   */
  /**
   * The first DESCENDANT of `type` in document order, or null.
   *
   * `findDescendant` stops at the first match; `descendants` cannot, because it returns a list.
   * Both read the same index, so a `null` here and an empty array there mean the same thing.
   */
  private findDescendant(node: Node, type: string): Node | null {
    if (node.type === type) return node
    const index = this.indexFor(node)
    const depth = index.nodes.get(node.id)!.depth
    const candidates = index.byType.get(type)
    if (!candidates) return null
    for (let i = this.lowerBound(candidates, node.startIndex); i < candidates.length; i++) {
      const candidate = candidates[i]
      if (candidate.startIndex > node.endIndex) break
      if (candidate.endIndex <= node.endIndex && index.nodes.get(candidate.id)!.depth > depth) return candidate
    }
    return null
  }

  /** The first entry of a document-order array whose `startIndex` is >= the given one. */
  private lowerBound(sorted: Node[], startIndex: number): number {
    let lo = 0
    let hi = sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (sorted[mid].startIndex < startIndex) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  private firstDescendant(node: Node, type: string): Node | null {
    return this.findDescendant(node, type)
  }

  /**
   * Every DESCENDANT of `type` in `node`'s subtree, in document order.
   *
   * `type` is REQUIRED, not optional. The walk this replaced had an optional type and an untyped
   * branch, and all 14 call sites passed one — so the untyped branch was unreachable code that a
   * source count would have called a feature. Requiring the argument turns that from a claim into
   * a compile error if a caller ever wants the untyped walk.
   */
  private descendants(node: Node, type: string): Node[] {
    const index = this.indexFor(node)
    // Non-null because `indexFor` inserts an entry for EVERY node it walks, and `node` came from
    // this tree. An absent entry would mean the index and the node disagree about the tree, and
    // the honest response to that is a crash rather than an empty list that reads as "no matches".
    const entry = index.nodes.get(node.id)!
    let memo = entry.descendants
    if (!memo) { memo = new Map(); entry.descendants = memo }
    const hit = memo.get(type)
    if (hit) return hit
    const found = this.withinType(index, node, type)
    memo.set(type, found)
    return found
  }

  /** Every node of `type` strictly inside `node`'s subtree, in document order. */
  private withinType(index: TreeIndex, node: Node, type: string): Node[] {
    const candidates = index.byType.get(type)
    if (!candidates) return []
    const depth = index.nodes.get(node.id)!.depth
    const found: Node[] = []
    for (let i = this.lowerBound(candidates, node.startIndex); i < candidates.length; i++) {
      const candidate = candidates[i]
      if (candidate.startIndex > node.endIndex) break
      // Three tests, and all three are needed. The interval pair says "not in a disjoint subtree";
      // the DEPTH is what says "not an ancestor", because a wrapper that adds no token shares its
      // child's byte range exactly and would otherwise pass as its own descendant.
      if (candidate.endIndex <= node.endIndex && index.nodes.get(candidate.id)!.depth > depth) found.push(candidate)
    }
    return found
  }

  private namedChildren(node: Node): Node[] {
    // Same non-null reasoning as `descendants`: the index walks every node of the tree.
    return this.indexFor(node).nodes.get(node.id)!.children
  }

  /**
   * 1-based rows AND columns.
   *
   * The engine's own ParseError range uses `startPosition.column + 1`
   * (engine.ts:1180) and every other analyzer that builds a range helper does
   * the same — this one was the only 0-based range in the tree, so all four
   * column fields of every SQL symbol were off by one across the whole corpus.
   * `startIndex`/`endIndex` stay 0-based byte offsets, as everywhere else.
   */
  private range(node: Node, state: ParseState): SqlSymbol["range"] {
    const slice = state.slice
    const startRow = node.startPosition.row + slice.rowOffset
    // W1: the end row is one past the last line when the node ends at the START of the row
    // after its final token — which is exactly what a whole-document node does in a file whose
    // last line is terminated. A symbol ending at the start of line L does not occupy L, so the
    // end is clamped by one. Measured: all 17 `sql` pool fixtures stored their `module` symbol
    // as `1-<line_count + 1>`, breaking `line_end <= file.line_count` by exactly one.
    const endRow = node.endPosition.row + slice.rowOffset
    const endsAtLineStart = node.endPosition.column === 0 && endRow > slice.rowOffset
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    return {
      startLine: startRow + 1,
      startColumn: node.startPosition.row === 0 ? node.startPosition.column + slice.columnOffset + 1 : node.startPosition.column + 1,
      endLine: endLine + 1,
      endColumn: node.endPosition.row === 0 ? node.endPosition.column + slice.columnOffset + 1 : node.endPosition.column + 1,
      startIndex: node.startIndex + slice.byteOffset,
      endIndex: node.endIndex + slice.byteOffset,
    }
  }

  private countLines(content: string): number {
    let lines = 1
    for (let i = 0; i < content.length; i++) if (content[i] === "\n") lines++
    return lines
  }
}

/**
 * The declaration nodes this grammar produces, as measured by
 * probe/grammar-census.mts over the dialect battery (321 distinct node types).
 * `create_policy` was measured dead on the PINNED grammar and is live on the
 * patched one: the pinned build produced ERROR for every policy shape tried, the
 * patched build parses all six (bare / FOR SELECT / AS PERMISSIVE / TO role /
 * permissive-only / FOR UPDATE … WITH CHECK) with zero errors. That is the whole
 * argument for a patched grammar in one line — the node type existed in the rule
 * set and was unreachable in the compiled artifact. The `*_statement` names the
 * previous version also matched
 * (`create_table_statement`, `insert_statement`, …) are not here because the
 * grammar never produces any of them either. script/m12/sql-node-types-compare.ts
 * fails this lane on exactly that class, over the whole corpus plus a declared
 * dialect battery rather than three fixture files.
 *
 * Exported so a measurement instrument reads THIS set instead of retyping it. The first version
 * of `sweep-reachability.mts` recovered the list by running a regular expression over this file's
 * source, which reaches comments and string literals alike and would silently return a plausible
 * wrong set on the next edit. `SQL_KEYWORDS` and `SQL_BUILTINS` above are exported for the same
 * reason. Adding to the set changes the product; reading it changes nothing.
 */
export const DECLARATION_NODES = new Set([
  "create_table",
  "create_view",
  "create_materialized_view",
  "create_index",
  "create_function",
  "create_procedure",
  "create_trigger",
  "create_type",
  "create_schema",
  "create_sequence",
  "create_role",
  "create_extension",
  "create_database",
  "create_policy",
])
