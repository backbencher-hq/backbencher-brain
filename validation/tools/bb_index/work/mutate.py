#!/usr/bin/env python3
"""Plant / restore mutants in the production path so every bb_index gate can be
shown RED before it is shown GREEN (campaign §0.2 #4).

Each mutant is a byte-level substitution against the SHIPPED source, applied and
reverted by exact string match, so a mutant that no longer applies is reported
rather than silently producing a green gate. Only files inside this lane's write
scope are touched; `src/ast/parallel-indexer.ts` is SHARED and contested, so every
mutation of it is behind an explicit opt-in flag and is reverted in the same call.
"""
import sys, pathlib, json

ROOT = pathlib.Path(__file__).resolve().parents[4]

MUTANTS = {
    # M1: remove the mtime+size change detection in the dir walk, so a CHANGED file
    #     is never reported as a candidate. A tool that cannot see an edit must fail.
    "M1-dir-change-blind": {
        "file": "src/ast/parallel-indexer.ts",
        "shared": True,
        "from": 'else if (Math.floor(row.last_modified) !== Math.floor(st.mtimeMs) || row.size_bytes !== st.size) changes.push({ path: p, type: "modified" })',
        "to":   'else if (false) changes.push({ path: p, type: "modified" })',
    },
    # M2: report a no-op as "indexed", the exact defect this product cannot afford:
    #     claiming work that did not happen.
    "M2-dir-noop-lies": {
        "file": "src/mcp/tools/bb_index/handler.ts",
        "shared": False,
        "from": 'if (changes.length === 0) {',
        "to":   'if (changes.length === 0) {\n            return textResult(JSON.stringify({ mode: "dir", path: raw, candidates: 0, processed: 0, deleted: 0, errors: 0, unchanged: true, outcome: "indexed" }, null, 2))',
    },
    # M3: drop the sha256 confirmation in the named-file fast path, so a file whose
    #     mtime+size still match but whose content changed is silently skipped.
    "M3-file-hash-blind": {
        "file": "src/ast/parallel-indexer.ts",
        "shared": True,
        "from": 'if (row.file_hash && row.file_hash === contentHash) {',
        "to":   'if (row.file_hash && row.file_hash === contentHash && false) {',
    },
    # M5: revert the IDX-009 fix — drop `derived` from the DIR-mode answer, so the
    #     reporting asymmetry the row fixed comes back. Proves the gate catches it.
    "M6-dir-no-derived": {
        "file": "src/mcp/tools/bb_index/handler.ts",
        "shared": False,
        # The expression appears in BOTH modes, so the anchor is the comment that
        # precedes only the dir-mode one plus the expression itself. Mutating the
        # file-mode copy would prove nothing about this row.
        "from": 'answers describe the same work in the same vocabulary.\n                    derived: r.derived ?? { pass: "deferred", phases: [], repairedInEdges: 0, touchedSymbols: 0 },',
        "to":   'answers describe the same work in the same vocabulary.\n                    nothing: undefined,',
    },
    # M7: revert IDX-014's fix — the ranked bare-name arm stops recording which
    #     strategy bound the row, which is the exact defect the row describes.
    "M7-ranked-arm-no-basis": {
        "file": "src/ast/import-resolution.ts",
        "shared": True,
        "from": '''             CASE WHEN p.best_tier = 'file' THEN 'r2-bare-name-same-file'\n                  ELSE 'r2-bare-name' END''',
        "to":   '''             'r2-bare-name' -- mutant: always the same, but still stamped''',
    },
    # M8: the REAL regression — remove the stamp entirely (the pre-fix shape), so the
    #     convergence assertion must fail because bq returns to 200.
    "M8-ranked-arm-unstamped": {
        "file": "src/ast/import-resolution.ts",
        "shared": True,
        "from": '''       SET target_symbol_id = p.target_symbol_id,\n           metadata = json_set(\n             COALESCE(brain_relationship.metadata, '{}'),\n             '$.bindingBasis',\n             CASE WHEN p.best_tier = 'file' THEN 'r2-bare-name-same-file'\n                  ELSE 'r2-bare-name' END\n           )''',
        "to":   '''       SET target_symbol_id = p.target_symbol_id''',
    },
    # M9: revert IDX-016 — restore the COALESCE(..., '') arm that made a file-level
    #     row claim "across files" unconditionally.
    "M9-cross-file-coalesce": {
        "file": "src/ast/import-resolution.ts",
        "shared": True,
        "from": '          is_cross_file = CASE\n            WHEN ${sourceFileIdSql()} IS NULL OR _res_name.file_id IS NULL THEN brain_relationship.is_cross_file\n            WHEN ${sourceFileIdSql()} <> _res_name.file_id THEN 1 ELSE 0 END',
        "to":   "          is_cross_file = CASE WHEN _res_name.file_id != COALESCE(\n            (SELECT file_id FROM brain_symbol WHERE brain_symbol.id = brain_relationship.source_symbol_id LIMIT 1), ''\n          ) THEN 1 ELSE 0 END",
    },
    # M10: revert IDX-017 — force 0 when there is no source SYMBOL, which is exactly the
    #      insert-time guard that made genuinely cross-file file-level rows claim "same file".
    "M10-cross-file-source-guard": {
        "file": "src/ast/parallel-indexer.ts",
        "shared": True,
        "from": '             const relIsCrossFile = !!resolvedRow?.file_id && resolvedRow.file_id !== fileId ? 1 : 0',
        "to":   '             const relIsCrossFile = sourceId !== null && !!resolvedRow?.file_id && resolvedRow.file_id !== fileId ? 1 : 0',
    },
    # M11: the decisive mutant — remove the `source_external` fallback from the ONE shared
    #      derivation, which is the single point every writer now goes through. This
    #      reproduces BOTH IDX-016 (file-level rows with no symbol source became
    #      "undecidable" and kept a stale/over-eager 1) and IDX-017 (they stayed 0).
    "M11-shared-derivation-no-external": {
        "file": "src/brain/cross-file.ts",
        "shared": True,
        "from": '  return `COALESCE(\n      (SELECT ss.file_id FROM brain_symbol ss WHERE ss.id = ${sourceSymbolIdExpr}),\n      (SELECT sbf.id FROM brain_file sbf\n        WHERE sbf.project_id = ${projectIdExpr} AND sbf.relative_path = ${sourceExternalExpr})\n    )`',
        "to":   '  return `(SELECT ss.file_id FROM brain_symbol ss WHERE ss.id = ${sourceSymbolIdExpr})`',
    },
    # M12: revert IDX-021 — echo the caller's RAW spelling again, which is the pre-fix
    #      shape: the same file then answers three different `path` values depending only
    #      on how it was spelled, and `errorDetail.file` goes back to machine-absolute.
    #      This mutant proves the IDX-021 gate asserts on the INVARIANT (one value across
    #      spellings) rather than on a single spelling an echo would also satisfy.
    "M12-report-path-echo": {
        "file": "src/mcp/tools/bb_index/handler.ts",
        "shared": False,
        "from": '                        path: projectRelative(projectPath, raw),\n                        indexed: r.indexed,',
        "to":   '                        path: raw,\n                        indexed: r.indexed,',
    },
    # M13: revert IDX-022 — the settled-tree arm answers in its old vocabulary again
    #      (`unchanged: true` boolean, no `derived`, no `walCheckpointed`), so dir mode
    #      reports two different shapes for one mode. Proves the key-set/type assertion is
    #      load-bearing rather than satisfied by any well-formed JSON.
    "M13-dir-two-shapes": {
        "file": "src/mcp/tools/bb_index/handler.ts",
        "shared": False,
        "from": '                        unchanged: 0,\n                        declined: 0,\n                        skipped: 0,\n                        outcome: "no-op",',
        "to":   '                        unchanged: true as any,\n                        outcome: "no-op",',
    },
    # M14: revert IDX-023 — drop the repair counts from the post answer, which is the pre-fix
    #      shape: a post that repaired 4 edges and one that repaired none become identical again.
    "M14-post-no-repair-count": {
        "file": "src/mcp/tools/bb_index/handler.ts",
        "shared": False,
        "from": 'integrityHealth: post.integrityHealth, repairedEdges: post.repairedEdges, unresolvedAfterResolve: post.unresolvedAfterResolve }',
        "to":   'integrityHealth: post.integrityHealth }',
    },
    # M15: revert IDX-024 — restore the EXACT pre-fix advice, which is the whole defect:
    #      "Generate embeddings with the bb_index tool ... mode: post". A mutant that merely LOOKS
    #      different while still naming `bb index` proves nothing: the FIRST version of this mutant
    #      did exactly that and the gate stayed GREEN over it — recorded here because a gate that
    #      passes its own mutant is the defect class this campaign keeps finding.
    "M15-embed-remedy-post": {
        "file": "src/brain/brain-index-health.ts",
        "shared": False,
        "from": '? `Generate embeddings with a plain index run: \`bb index "<project path>"\` — its embedding reconcile pass backfills the configured model over the kinds already targeted; kinds that never appear in the embedding table need an analyzer that emits a snippet for them, not a reindex. mode=post does NOT embed, so it cannot close this gap.`',
        "to":   '? `Generate embeddings with the bb_index tool: { path: "<project path>", mode: "post" } (CLI: bb index "<project path>").`',
    },
    # M4: make a no-op WRITE (bump a row) so the byte-identity arm can fail.
    "M4-noop-writes": {
        "file": "src/mcp/tools/bb_index/handler.ts",
        "shared": False,
        "from": '    const abs = path.isAbsolute(raw) ? raw : path.resolve(projectPath, raw)',
        "to":   '    const abs = path.isAbsolute(raw) ? raw : path.resolve(projectPath, raw)\n    try { const { BrainDatabase } = await import("../../../brain/database"); const rdb = await BrainDatabase.getRawInstance(projectId as any); rdb.prepare("UPDATE brain_index_status SET total_files = total_files + 0, status = status WHERE project_id = ?").run(projectId) } catch {}',
    },
}

def main():
    action = sys.argv[1]
    name = sys.argv[2]
    m = MUTANTS.get(name)
    if not m:
        print(json.dumps({"ok": False, "error": f"unknown mutant {name}", "known": sorted(MUTANTS)}))
        return 2
    if m["shared"] and action in ("apply", "restore") and "--allow-shared" not in sys.argv:
        print(json.dumps({"ok": False, "error": f"{name} touches the SHARED {m['file']}; pass --allow-shared to confirm the Lead was messaged"}))
        return 3
    p = ROOT / m["file"]
    s = p.read_text()
    if action == "apply":
        if m["to"] in s and m["from"] not in s:
            print(json.dumps({"ok": True, "note": "already applied", "file": m["file"]}))
            return 0
        if s.count(m["from"]) != 1:
            print(json.dumps({"ok": False, "error": f"anchor count {s.count(m['from'])} != 1", "file": m["file"]}))
            return 4
        p.write_text(s.replace(m["from"], m["to"]))
        print(json.dumps({"ok": True, "action": "apply", "mutant": name, "file": m["file"]}))
    elif action == "restore":
        if m["from"] in s and m["to"] not in s:
            print(json.dumps({"ok": True, "note": "already restored", "file": m["file"]}))
            return 0
        if s.count(m["to"]) != 1:
            print(json.dumps({"ok": False, "error": f"mutant text count {s.count(m['to'])} != 1", "file": m["file"]}))
            return 4
        p.write_text(s.replace(m["to"], m["from"]))
        print(json.dumps({"ok": True, "action": "restore", "mutant": name, "file": m["file"]}))
    else:
        print(json.dumps({"ok": False, "error": f"unknown action {action}"}))
        return 2
    return 0

if __name__ == "__main__":
    sys.exit(main())
