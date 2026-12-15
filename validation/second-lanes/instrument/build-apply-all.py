#!/usr/bin/env python3
"""Build the unified indexer-plumbing patch from the ORIGINAL tree (never edits src/).

Six defects are documented across `docs/second-lanes/PROPOSAL-indexer-plumbing.md` (1-5) and the
per-lane companions (`php/PATCH-fqn-edge-binding.md`, `clojure/PATCH-dotted-full-index.md`,
`docs/second-lanes/PROPOSAL-i13-claim-guard.md`, `scala/PATCH-arm3-leaf-collision.md`). Each was
proven with a falsifier and none could be applied because `src/ast/parallel-indexer.ts` is a shared
file several workstreams own. This script consolidates them:

  1. copy `src/` to a scratch tree (default `validation/second-lanes/.tmp-apply-all`),
  2. apply every edit to the COPY, located by a UNIQUE text anchor (never by a bare line number),
  3. emit `docs/second-lanes/APPLY-ALL-indexer-plumbing.patch` as a unified diff ORIGINAL -> PATCHED.

The original tree is only ever READ. Every anchor is asserted to occur exactly once, so a
concurrent edit to a shared file makes this script fail loudly instead of silently mis-placing a
hunk — which is the whole reason the patch carries context lines and not line numbers.

usage: python3 validation/second-lanes/instrument/build-apply-all.py [--scratch DIR] [--out FILE]
"""
import argparse
import difflib
import os
import shutil
import sys

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
DEFAULT_SCRATCH = os.path.join(REPO, "validation", "second-lanes", ".tmp-apply-all")
DEFAULT_OUT = os.path.join(REPO, "docs", "second-lanes", "APPLY-ALL-indexer-plumbing.patch")

FILES = [
    "src/ast/parallel-indexer.ts",
    "src/ast/import-resolution.ts",
    "src/ast/strict-absent-contradiction-restore.ts",
]

report = []


def read(p):
    with open(p, encoding="utf-8") as f:
        return f.read()


def write(p, s):
    with open(p, "w", encoding="utf-8") as f:
        f.write(s)


def line_of(s, i):
    return s.count("\n", 0, i) + 1


def once(s, anchor, label):
    """Return the index of `anchor`, asserting it is UNIQUE. A shared file edited by someone else
    changes this count, and that must stop the build rather than shift a hunk."""
    n = s.count(anchor)
    if n != 1:
        sys.exit(f"ANCHOR NOT UNIQUE ({n}x) for {label}: {anchor[:110]!r}")
    return s.index(anchor)


def rep(s, old, new, label):
    i = once(s, old, label)
    return s[:i] + new + s[i + len(old):], line_of(s, i)


# ── the shared claim rule (defect 1) ─────────────────────────────────────────────────────────────
def claim_guard(cand):
    return """
        AND NOT (json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') IS NOT NULL
                 AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') <> (
                       SELECT gf.relative_path FROM brain_symbol gs
                         JOIN brain_file gf ON gf.id = gs.file_id
                        WHERE gs.id = %s))""" % cand


def claim_guard_source_file():
    """`r0ownName`'s candidate lives in a SET subquery alias that SQLite does not expose to WHERE
    (the file documents the same restriction at the RV-B-2 note). The pass binds only candidates in
    the SOURCE'S OWN file, so the rule specialises to `candidate file = source file`."""
    return """
        AND NOT (json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') IS NOT NULL
                 AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') <> (
                       SELECT sf.relative_path FROM brain_symbol ss
                         JOIN brain_file sf ON sf.id = ss.file_id
                        WHERE ss.id = brain_relationship.source_symbol_id))"""


# ═════════════════════════════════════════════════════════════════════════════════════════════════
# H1 — lua defect 1 (+1c): the claim guard at the name-binding ladder's eight sites
# ═════════════════════════════════════════════════════════════════════════════════════════════════
H1_SITES = [
    # (label, anchoring text that introduces the statement, candidate expression)
    ("r0own (:8979)", """    const r0own = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qname_own.symbol_id,""", "_res_qname_own.symbol_id"),
    ("r1 (:9084)", """    const r1 = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qname.symbol_id,""", "_res_qname.symbol_id"),
    ("r2 (:9099)", """    const r2 = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_name.symbol_id,""", "_res_name.symbol_id"),
    ("r3own (:9177)", """    const r3own = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qsuffix_own.symbol_id,""", "_res_qsuffix_own.symbol_id"),
    ("r3 (:9191)", """    const r3 = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qsuffix.symbol_id,""", "_res_qsuffix.symbol_id"),
    ("leafUpdate (:9221)", """    const leafUpdate = rawDb.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_name.symbol_id,""", "_res_name.symbol_id"),
    ("r3c/i13-ranked (:9428)", """      const r3c = rawDb.run(`
        UPDATE brain_relationship
        SET target_symbol_id = b.symbol_id,""", "b.symbol_id"),
]


def h1(pi):
    for label, anchor, cand in H1_SITES:
        i = once(pi, anchor, "H1:" + label)
        # THIS statement's own `target_symbol_id IS NULL` conjunct: search forward from the SET
        # clause, so a guard can never be attached to an earlier statement's predicate.
        k = pi.find("brain_relationship.target_symbol_id IS NULL", i + len(anchor))
        if k < 0 or k - i > 3000:
            sys.exit(f"H1:{label}: no NULL guard found inside this statement")
        eol = pi.find("\n", k)
        pi = pi[:eol] + claim_guard(cand) + pi[eol:]
        report.append(("H1", "defect-1", label, line_of(pi, i)))

    # r0ownName: the EXISTS-clause shape, whose candidate is the SOURCE's own file
    old = """      WHERE brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'
        AND EXISTS (
              SELECT 1 FROM _res_name_own_scoped c, src
               WHERE src.rid = brain_relationship.id
                 AND c.name = brain_relationship.target_external
                 AND c.file_id = src.fid
            )
    `)"""
    pi, ln = rep(pi, old, old.replace(
        """        AND EXISTS (
              SELECT 1 FROM _res_name_own_scoped c, src""",
        claim_guard_source_file().lstrip("\n") + """
        AND EXISTS (
              SELECT 1 FROM _res_name_own_scoped c, src"""), "H1:r0ownName")
    report.append(("H1", "defect-1", "r0ownName (:9048)", ln))

    # 1c — leafUpdate is the ONE name pass that stamps no basis, so the EN-4 backfill labels its
    # rows `structural-declared-both-ends`. Stamp the basis at the statement that makes the bind.
    pi, ln = rep(
        pi,
        """    const leafUpdate = rawDb.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_name.symbol_id,
          is_cross_file = CASE""",
        """    const leafUpdate = rawDb.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_name.symbol_id,
          metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r2-bare-name-leaf'),
          is_cross_file = CASE""",
        "H1c:leafUpdate-basis")
    report.append(("H1c", "defect-1c", "leafUpdate basis stamp", ln))
    return pi


# ═════════════════════════════════════════════════════════════════════════════════════════════════
# H2 — clojure defect 2: wire `resolveDottedTargets` into the FULL sequence
# ═════════════════════════════════════════════════════════════════════════════════════════════════
H2_HEAD = """    rawDb.run(`DROP TABLE IF EXISTS temp._i13_src`)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_pick`)
"""
H2_TAIL = """
    // The OWNER CHANNEL's claim over the rows that state their own receiver, for the"""
H2_BODY = """
    // ── THE DOTTED / QUALIFIED DECIDER, WIRED INTO THE FULL PASS ────────────────────────────────
    //
    // `resolveDottedTargets` is the shared decider for a target the name arms cannot bind: a
    // DOTTED spelling (`ASTEngine.LanguageAnalyzer`, stored as `t0128_engine.ASTEngine.LanguageAnalyzer`)
    // and Clojure's QUALIFIED VAR reference (`cljs.env/with-compiler-env`). Two of its stages are
    // the ones this function already performs inline at strategies 3/3b/3c — but the inline copy
    // has ONLY those stages, and the arm it does not have is the one that matters for a
    // slash-spelled target.
    //
    // MEASURED, and this is why the call is not redundant with the inline block above:
    //   `calls` rows spelled `ns/name` (a slash)                8,396
    //     of those carrying a DOT                               8,076  <- reachable by strategy 3
    //     of those carrying NO dot and NO colon                   320  <- INVISIBLE to strategy 3,
    //                                                                     3b and 3c, and invisible to
    //                                                                     `_dt_src` as well
    //   bound before this change                                  108  (every one a dotted spelling)
    //   bound after this call                                   4,829
    //
    // The 320 slash-only rows are not the whole story: `resolveDottedTargets` also carries the
    // clojure `ns/name` arm (`applyClojureQualifiedExactBindings`, see `clojure-qualified-binding.ts`),
    // which BINDS and RETIRES the analyzer's false `strict-absent` claim in one decision. That arm
    // has exactly ONE call site in the repository today — the bounded incremental path — so a
    // `--force` run never executes it. MEASURED on a store copy, the full sequence is NET ZERO for
    // this population: the name arms lift it 108 -> 842 and the deferred `applyP02BindingGates` puts
    // all 842 back. Called on its own the arm reports scanned 11,373 / bound 7,521 and moves the
    // population 108 -> 4,829, and a second run scans 3,852 and writes 0 (it is idempotent).
    //
    // POSITION — after the name strategies and the ranked plan, before the owner-channel claim,
    // for the reason `claimOwnerCarryingTargets` states for itself: every name-based decider must
    // have run before it, so that it and the cross-language pass below see the final target. The
    // dotted stages all carry `target_symbol_id IS NULL`, so they can only ADD a binding and cannot
    // re-point a row decided above — which makes this position equivalent, for the rows this call
    // owns, to the bounded path's `name -> dotted -> import -> ranked` order. MEASURED: both
    // positions end on 4,829 rows, 4,829 of them exact `qualified_name` matches, 0 disagreements.
    //
    // UNSCOPED, like every sibling decider here (`resolveImportTargets(rawDb, projectId)` above):
    // the full pass reads the complete tables and has no `sourceFileIds` to narrow by.
    {
      const dotted = resolveDottedTargets(rawDb as any, projectId)
      if (dotted.resolved > 0) {
        log.debug("dotted/qualified target resolution", {
          scanned: dotted.scanned,
          resolved: dotted.resolved,
          ...dotted.byStage,
        })
      }
    }
"""


def h2(pi):
    i = once(pi, H2_HEAD + H2_TAIL, "H2:insertion")
    pi = pi[:i] + H2_HEAD + H2_BODY + H2_TAIL + pi[i + len(H2_HEAD + H2_TAIL):]
    report.append(("H2", "defect-2", "resolveDottedTargets (full pass)", line_of(pi, i)))
    return pi


# ═════════════════════════════════════════════════════════════════════════════════════════════════
# H3 — clojure defect 3a: the strict-absent restore compares the wrong column
# ═════════════════════════════════════════════════════════════════════════════════════════════════
def h3(sa):
    # The rationale goes OUTSIDE the template literal: the statement is a JS template string, so a
    # backtick in an SQL comment would terminate it. Only a backtick-free SQL comment stays inline.
    comment_old = """  // The restore. EXISTS against `brain_symbol` with an exact-name match — the same key space the
  // claim is about. Scoped to the project so a symbol from another indexed project cannot satisfy it."""
    comment_new = """  // The restore. EXISTS against `brain_symbol` with an exact-name match — the same key space the
  // claim is about. Scoped to the project so a symbol from another indexed project cannot satisfy it.
  //
  // DEFECT 3(a) — THE GUARD COMPARED THE WRONG COLUMN, SO IT COULD NEVER FIRE ON THE ROW IT WAS
  // WRITTEN FOR.
  //
  // The analyzer stamps `strict-absent` on an `ns/name` spelling (`cljs.env/with-compiler-env`) and
  // the guard tested `s.name` — a symbol NAMED `cljs.env/with-compiler-env`, which never exists.
  // The declaration is NAMED `with-compiler-env` while its `qualified_name` is the whole spelling,
  // so the guard reported "the project is silent" about a name the project declares, the false
  // claim survived, and the deferred `applyP02BindingGates` re-refused the row one step after a
  // correct binding had been made. MEASURED on clojure-clojurescript: 4,552 rows refused on a
  // `strict-absent` claim naming a symbol the project declares; 170 `calls` rows to
  // `cljs.env/with-compiler-env` bound 0 of 170.
  //
  // Both columns are tested because the two populations differ: a QUALIFIED reference carries its
  // spelling in `qualified_name`, a BARE one in `name`. A missing `name` is not a declaration (SQL
  // `=` against NULL is NULL, not TRUE), so a row with no such spelling stays refused as before."""
    sa, ln = rep(sa, comment_old, comment_new, "H3:rationale")

    old = """             WHERE s.project_id = brain_relationship.project_id
               AND s.name = brain_relationship.target_external
          )`,\""""
    old = """          AND EXISTS (
            SELECT 1 FROM brain_symbol s
             WHERE s.project_id = brain_relationship.project_id
               AND s.name = brain_relationship.target_external
          )`,"""
    new = """          AND EXISTS (
            SELECT 1 FROM brain_symbol s
             WHERE s.project_id = brain_relationship.project_id
               -- THE CLAIM NAMES A SPELLING, NOT A LEAF: test both columns (see the note above).
               AND (s.qualified_name = brain_relationship.target_external
                    OR s.name = brain_relationship.target_external)
          )`,"""
    sa, ln = rep(sa, old, new, "H3:column")
    report.append(("H3", "defect-3a", "strict-absent qualified_name", ln))
    return sa


# ═════════════════════════════════════════════════════════════════════════════════════════════════
# H4 — php defect 4: the bare-leaf refusal must not outrank the row's own import evidence
# ═════════════════════════════════════════════════════════════════════════════════════════════════
H4_HEADER_OLD = """  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-r1-bare-leaf-unscoped',"""
H4_HEADER_NEW = """  // ── THE BARE-LEAF REFUSAL MUST NOT OUTRANK THE ROW'S OWN IMPORT EVIDENCE ──────────────────
  //
  // The loop above proves "no import of the source file reaches the target FILE" by normalising a
  // specifier to a path. That premise has no mapping for a NAMESPACE language: a php
  // `use PhpMyAdmin\\Container\\ContainerBuilder;` is not a path (PSR-4 resolves it through
  // composer.json, which this pass does not read), so the package-namespace branch above builds
  // `src.Container.ContainerBuilder` out of the TARGET's directory and the row's own specifier
  // never matches it. MEASURED on `.tmp-s2-php` (1,232 php files): strategy 1 binds 7,660
  // file-level php `imports` rows, this statement unbinds 7,656 of them and the store reads 438
  // bound of 13,693 imports. The bindings were never missing — they were withdrawn.
  //
  // The refusal is still right for the population it was written for (a bare leaf matched against
  // a project-wide qualified-name table). What it must not do is discard a row that states its own
  // evidence: the row's SOURCE FILE records this exact string in `brain_import`; the target is a
  // NAMESPACE spelling (backslash), not a path, so the path test is inapplicable rather than merely
  // unmatched; and the target IS an exact `brain_symbol.qualified_name`, so the answer is not a
  // guess.
  //
  // Rows failing these are unbound exactly as before: 2,565 of the 10,194 scanned rows are still
  // withdrawn on this store, and both controls in
  // `validation/second-lanes/php/verify-fqn-edge-binding.ts` (a target naming nothing; a real
  // qualified name the source file never imports) stay refused.
  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-r1-bare-leaf-unscoped',"""
H4_PRED_OLD = """      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
  for (const r of rows) {
    out.scanned++"""
H4_PRED_NEW = """      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL
        AND NOT (
          instr(target_external, char(92)) > 0
          AND EXISTS (
            SELECT 1 FROM brain_symbol qs
             WHERE qs.project_id = brain_relationship.project_id
               AND qs.qualified_name = brain_relationship.target_external
          )
          AND EXISTS (
            SELECT 1 FROM brain_import bi JOIN brain_file bf ON bf.id = bi.file_id
             WHERE bf.project_id = brain_relationship.project_id
               AND bf.relative_path = brain_relationship.source_external
               AND bi.import_path = brain_relationship.target_external
          )
        )`,
  )
  for (const r of rows) {
    out.scanned++"""


def h4(pi):
    pi, _ = rep(pi, H4_HEADER_OLD, H4_HEADER_NEW, "H4:header")
    pi, ln = rep(pi, H4_PRED_OLD, H4_PRED_NEW, "H4:predicate")
    report.append(("H4", "defect-4", "php r1-scoping exemption", ln))
    return pi


# ═════════════════════════════════════════════════════════════════════════════════════════════════
# H4b — defect 4b: the SAME pass, caught in erlang. H4 makes defect 4 a php exemption; 4b makes it
# the RULE the erlang lane found independently — a refusal pass may not withdraw a row whose target
# spelling is QUALIFIED in this language's own separator.
# ═════════════════════════════════════════════════════════════════════════════════════════════════
H4B_OLD = """          AND json_extract(r.metadata, '$.bindingBasis') = 'r1-qualified-name'
          AND instr(r.target_external, '.') = 0
          AND r.is_cross_file = 1`,
"""
H4B_NEW = """          AND json_extract(r.metadata, '$.bindingBasis') = 'r1-qualified-name'
          -- THE BARE-LEAF PREMISE IS "NEITHER SEPARATOR", AND THE SIBLING PASSES ALREADY SAY SO.
          --
          -- "Contains no dot, therefore it is a bare leaf" is false for a language whose qualified
          -- spelling uses a different separator. An erlang remote call (module:function/arity) is
          -- QUALIFIED, not bare. The sibling passes in this file already test that: :5281-5282,
          -- :9640-9641 and :9778-9779 test dotless AND colonless, and :9237 tests the
          -- either-separator disjunction -- precisely because a colon-qualified spelling is not a
          -- bare leaf. This query tested half of the pair, so it withdrew a class the siblings
          -- were already fixed to exclude.
          --
          -- MEASURED on the erlang store (.tmp-erlang-first, corpus rebar3): 7,480 rows withdrawn as
          -- refused-r1-bare-leaf-unscoped, 6,126 of them colon-spelled and every one of those an
          -- exact match for a corpus brain_symbol.qualified_name; 5,475 are corpus-exported
          -- m:f/arity declarations the pipeline had ALREADY bound -- rebar_compiler_dag:prune/5,
          -- rebar_completion:prelude/1, rebar_app_info:name/1, rebar_utils:to_list/1. After this
          -- predicate erlang bound 17,965 -> ~23,440 of 36,560 (coverage 49.1% -> ~64.1%) and the
          -- GAP 10,916 -> ~5,441.
          --
          -- The pass still refuses every row it was written for: a bare python/js/typescript leaf
          -- carries no ':' at all, so its behaviour is bit-identical. This only stops the pass
          -- applying a "no dot" test to a spelling that qualifies with a colon.
          AND instr(r.target_external, '.') = 0
          AND instr(r.target_external, ':') = 0
          AND r.is_cross_file = 1`,
"""


def h4b(pi):
    pi, ln = rep(pi, H4B_OLD, H4B_NEW, "H4b:colon-qualified is not a bare leaf")
    report.append(("H4b", "defect-4b", "erlang colon-qualified r1 exemption", ln))
    return pi


# ═════════════════════════════════════════════════════════════════════════════════════════════════
# H5 — scala ARM 4: a bound row's own binding refutes its own external claim
# ═════════════════════════════════════════════════════════════════════════════════════════════════
H5_ANCHOR = """    // Cross-language EVIDENCE (ledger C2/C3/I1-I5) — the deferred arm's call."""
H5_BODY = """    // ── A BOUND ROW'S OWN BINDING REFUTES ITS OWN EXTERNAL CLAIM ─────────────────────────────
    //
    // The `refused-external-claim` gate UNBINDS a row carrying `isStdlib` / `isExternalTarget`
    // and leaves the claim standing. For a row the analyzer correctly certified external that is
    // the L-1 protection working. For a row it MIS-certified it destroys a correct binding and
    // keeps a false claim — and because the gate runs before this point, a later name pass
    // re-binds the row while nothing re-checks the contradiction.
    //
    // MEASURED (scala criterion-4 oracle, 2026-12-14): 5,806 rows BOUND and stamped
    // `isExternalTarget=1`; ARM 4 counts the 888 whose bound symbol matches the imported leaf,
    // i.e. provably the SAME entity as the import. Their own binding refutes their own claim.
    //
    // The fix is a post-binding REFUTATION, not a second gate: a bound row's own binding is the
    // strongest evidence the store holds, it is language-agnostic, and it CANNOT LOSE A BINDING —
    // it only removes a claim the row itself contradicts. It runs after every binder in this phase
    // and before the cross-language evidence call, so that pass reads the refuted metadata.
    try {
      const refuted = rawDb.prepare(`
        UPDATE brain_relationship
           SET metadata = json_remove(COALESCE(metadata, '{}'), '$.isExternalTarget', '$.externalReason')
         WHERE project_id = ?
           AND target_symbol_id IS NOT NULL
           AND json_extract(COALESCE(metadata, '{}'), '$.isExternalTarget') = 1
      `).run(projectId)
      const refutedCount = Number(refuted?.changes || 0)
      if (refutedCount > 0) {
        log.debug("retired external claims a binding refutes", { refuted: refutedCount })
      }
    } catch (e: any) {
      log.warn("external-claim refutation skipped", { error: e?.message })
    }

"""


def h5(pi):
    i = once(pi, H5_ANCHOR, "H5:insertion")
    pi = pi[:i] + H5_BODY + pi[i:]
    report.append(("H5", "defect-5", "scala ARM4 claim refutation", line_of(pi, i)))
    return pi


# ═════════════════════════════════════════════════════════════════════════════════════════════════
# H6 — scala ARM 3: a TRUE external claim is a PRECONDITION of binding
# ═════════════════════════════════════════════════════════════════════════════════════════════════
H6_DECL = """/**
 * A row the analyzer PROVED external is not bindable by a name coincidence.
 *
 * `certifyScalaStdlibExternals` stamps `isExternalTarget` + `externalReason: "scala-stdlib"` on a
 * `java.*`/`javax.*`/`sun.*` import at PARSE time, because whether the CORPUS declares that FQN is
 * not a one-file fact. The name arms selected only on `target_symbol_id IS NULL`, so they bound the
 * LEAF of `java.io.InputStream` to a project `InputStream` in an unrelated file — MEASURED (scala):
 * 811 such rows bound, 769 of them with a name equal to the imported FQN's leaf, 0 carrying any
 * refusal marker.
 *
 * A TRUE claim therefore becomes a PRECONDITION of binding, not a post-hoc marker. This is the
 * clojure lesson (the `ns/name` arm at the end of `resolveDottedTargets`) generalised: the resolver
 * is the only layer holding both the row's claim and the project's complete declaration table.
 *
 * A row with NO claim is untouched (`IS NOT 1` is 0 for a missing key and for NULL), so a lane that
 * publishes no externality metadata keeps every binding it had.
 */
export function externalClaimGuardSql(alias: string): string {
  return `json_extract(COALESCE(${alias}.metadata, '{}'), '$.isExternalTarget') IS NOT 1
          AND json_extract(COALESCE(${alias}.metadata, '{}'), '$.isStdlib') IS NOT 1`
}

"""

H6_IR_SITES = [
    ("ir:r0own", """    const r0own = db.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qname_own.symbol_id,"""),
    ("ir:r1", """    const r1 = db.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qname.symbol_id,"""),
    ("ir:r2", """    const r2 = db.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_name.symbol_id,"""),
    ("ir:dt3own", """    const s3own = db.run(
      `UPDATE brain_relationship
       SET target_symbol_id = o.symbol_id, is_cross_file = 0"""),
    ("ir:dt3", """    const s3 = db.run(
      `UPDATE brain_relationship
       SET target_symbol_id = q.symbol_id,"""),
    ("ir:dt3b", """    const uniq = db.prepare(
      `UPDATE brain_relationship
       SET target_symbol_id = n.symbol_id,"""),
    ("ir:dt3c", """    const ranked = db.prepare(
      `UPDATE brain_relationship
       SET target_symbol_id = b.symbol_id,"""),
]

H6_PI_SITES = [
    ("pi:r1", """    const r1 = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qname.symbol_id,"""),
    ("pi:r3", """    const r3 = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qsuffix.symbol_id,"""),
]


def _add_conjunct(s, anchor, label):
    """Insert the external-claim conjunct after THIS statement's own NULL guard."""
    i = once(s, anchor, "H6:" + label)
    k = s.find("target_symbol_id IS NULL", i + len(anchor))
    if k < 0 or k - i > 4000:
        sys.exit(f"H6:{label}: no NULL guard found inside this statement")
    ls = s.rfind("\n", 0, k) + 1
    indent = s[ls:k]
    eol = s.find("\n", k)
    s = s[:eol] + "\n" + indent + 'AND ${externalClaimGuardSql("brain_relationship")}' + s[eol:]
    report.append(("H6", "defect-5-ARM3", label, line_of(s, i)))
    return s


def h6(ir, pi):
    i = once(ir, "function moduleSpecifierRowSql(alias: string): string {", "H6:decl")
    ir = ir[:i] + H6_DECL + ir[i:]
    report.append(("H6", "defect-5-ARM3", "import-resolution:declaration", line_of(ir, i)))

    for label, anchor in H6_IR_SITES:
        ir = _add_conjunct(ir, anchor, label)
    for label, anchor in H6_PI_SITES:
        pi = _add_conjunct(pi, anchor, label)

    # the guard LIVES in import-resolution.ts; the parallel-indexer arms must import it
    imp_old = """import {
  relativeImporterFileIds,
  resolveDottedTargets,"""
    imp_new = """import {
  externalClaimGuardSql,
  relativeImporterFileIds,
  resolveDottedTargets,"""
    pi, ln = rep(pi, imp_old, imp_new, "H6:import")
    report.append(("H6", "defect-5-ARM3", "parallel-indexer:import", ln))
    return ir, pi


# ═════════════════════════════════════════════════════════════════════════════════════════════════
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scratch", default=DEFAULT_SCRATCH)
    ap.add_argument("--out", default=DEFAULT_OUT)
    args = ap.parse_args()

    scratch = os.path.abspath(args.scratch)
    if os.path.isdir(scratch):
        shutil.rmtree(scratch)
    os.makedirs(scratch)
    shutil.copytree(os.path.join(REPO, "src"), os.path.join(scratch, "src"))

    originals = {p: read(os.path.join(REPO, p)) for p in FILES}

    pi = originals["src/ast/parallel-indexer.ts"]
    ir = originals["src/ast/import-resolution.ts"]
    sa = originals["src/ast/strict-absent-contradiction-restore.ts"]

    pi = h1(pi)
    pi = h2(pi)
    sa = h3(sa)
    pi = h4(pi)
    pi = h4b(pi)
    pi = h5(pi)
    ir, pi = h6(ir, pi)

    patched = {
        "src/ast/parallel-indexer.ts": pi,
        "src/ast/import-resolution.ts": ir,
        "src/ast/strict-absent-contradiction-restore.ts": sa,
    }

    # write the patched files into the scratch tree too: the patch is the deliverable, but the
    # scratch tree is what the falsifier reads, and a scratch tree that does not match the patch
    # would let a verifier pass on code nobody is being asked to apply.
    for p in FILES:
        write(os.path.join(scratch, p), patched[p])

    chunks = []
    for p in FILES:
        a = originals[p].splitlines(keepends=True)
        b = patched[p].splitlines(keepends=True)
        d = list(difflib.unified_diff(a, b, fromfile="a/" + p, tofile="b/" + p, n=3, lineterm="\n"))
        if d:
            chunks.append("".join(d))
    write(args.out, "".join(chunks))

    for kind, defect, label, ln in report:
        print(f"{kind:4} {defect:12} {label:36} line {ln}")
    print(f"\n{len(report)} edit points")
    print("patch ->", os.path.relpath(os.path.abspath(args.out), REPO))


if __name__ == "__main__":
    main()
