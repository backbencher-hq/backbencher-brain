"""Re-apply the two proven P0 fixes (AB-1 embeddings coverage, AB-2 JSON duplicate contains).

Kept as a script AND a patch because the checkout has a concurrent writer that reverted
src/ at 18:31 on 2026-12-06, destroying both my fixes and another agent's. A fix that lives
only in the working tree is not durable in this repo.
"""
import re, sys, pathlib

root = pathlib.Path("<corpus-root>/mcp/backbencher-brain")
pi = root / "src/ast/parallel-indexer.ts"
cli = root / "src/cli/index.ts"

# ── AB-1 ──────────────────────────────────────────────────────────────────────
old1 = '''  const mismatched =
    storedModels.length === 0 ||
    storedModels.some((row) => row.model !== cfg.model) ||
    (cfg.dimension !== undefined && storedModels.some((row) => row.dimension !== cfg.dimension && row.model === cfg.model))
  if (!mismatched) return { ...empty, status: "in-sync", storedModels }
'''
new1 = '''  const mismatched =
    storedModels.length === 0 ||
    storedModels.some((row) => row.model !== cfg.model) ||
    (cfg.dimension !== undefined && storedModels.some((row) => row.dimension !== cfg.dimension && row.model === cfg.model))

  // COVERAGE IS NOT MODEL IDENTITY (AB-1). The pass used to return `in-sync` as soon as every
  // STORED row carried the configured model, and never asked how many symbols had no row at all.
  // Measured on .corpus/lodash: 2,030 of 3,576 symbols held a vector and 1,546 held none, yet the
  // pass reported `in-sync` and re-running `bb index` could not repair it — so semantic search was
  // silently 57% covered with no way to recover short of `--force`.
  //
  // The two states are different questions and both must be answered: a WRONG MODEL invalidates
  // stored vectors, and a MISSING VECTOR is lost coverage. `mismatched` alone answered the first.
  // Counting the uncovered symbols here is what makes the second answerable, because the very next
  // statement is the "in-sync" fast path that would otherwise skip them.
  const uncoveredSymbols = Number(
    (rawDb
      .prepare(
        `SELECT COUNT(*) AS c FROM brain_symbol s
           LEFT JOIN brain_semantic_embedding e
             ON e.project_id = s.project_id AND e.entity_id = s.id AND e.embedding_model = ?
          WHERE s.project_id = ? AND e.entity_id IS NULL`,
      )
      .get(cfg.model, projectId) as any)?.c ?? 0,
  )
  empty.symbols = uncoveredSymbols
  if (!mismatched && uncoveredSymbols === 0) return { ...empty, status: "in-sync", storedModels }
'''

# ── AB-2 ──────────────────────────────────────────────────────────────────────
old2 = '''                 containsPairs.add(`${srcLeaf} ${tgtLeaf}`)
                 containsPairs.add(`${tgtLeaf} ${srcLeaf}`)
               }'''
new2 = '''                 containsPairs.add(`${srcLeaf} ${tgtLeaf}`)
                 containsPairs.add(`${tgtLeaf} ${srcLeaf}`)
                 // AB-2: ALSO register the SHORT source leaf. This is ADDITIVE ON PURPOSE — it can
                 // only make the guard fire MORE often, never less, so no edge that deduped before
                 // can start duplicating.
                 //
                 // The JSON lane emits BOTH endpoints as qualified paths (`libs.Clean 2.4[0]` ->
                 // `libs.Clean 2.4[0].name`) while the writer probes the owner leaf and
                 // `symbol.name`. Keyed on the long source spelling the guard never matched, so
                 // every JSON containment was stored twice — once by the analyzer with
                 // `endpoints: "qualified_path"`, once synthesized with `endpoints: null`.
                 // Measured: lodash 0 -> 52 groups, cloogle.org 37 -> 160 (131 in one `libs.json`).
                 //
                 // Registering the short form ALONGSIDE the long one is what keeps the YAML lane
                 // intact: a YAML owner's id embeds its DOTTED name (`.github.workflows.ci-bun`),
                 // so the writer legitimately probes the long spelling and needs that key present.
                 // Replacing instead of adding fixed JSON and broke YAML (0 -> 26 groups).
                 const srcLeafTail = srcLeaf.includes(".") ? srcLeaf.split(".").pop()! : srcLeaf
                 if (srcLeafTail && srcLeafTail !== srcLeaf) {
                   containsPairs.add(`${srcLeafTail} ${tgtLeaf}`)
                   containsPairs.add(`${tgtLeaf} ${srcLeafTail}`)
                 }
               }'''

# ── AB-1b (CLI honesty) ───────────────────────────────────────────────────────
old3 = '''          console.log(
            `  embeddings: configured model changed — ${previous} → ${info.configuredModel}; re-embedding ${info.symbols.toLocaleString()} of ${info.totalSymbols.toLocaleString()} symbol(s) still on another model…`,
          )
        },'''
new3 = '''          // Two different reasons reach this pass (AB-1): every stored vector is on another model
          // (a migration), or some symbols simply have no vector under the configured one (lost
          // coverage). Reporting the first for both told a user whose model never changed that it
          // had changed. The stored models name the fact, so the sentence is chosen from it.
          const modelChanged = info.storedModels.some((row) => row.model !== info.configuredModel)
          if (modelChanged) {
            console.log(
              `  embeddings: configured model changed — ${previous} → ${info.configuredModel}; re-embedding ${info.symbols.toLocaleString()} of ${info.totalSymbols.toLocaleString()} symbol(s) still on another model…`,
            )
          } else {
            console.log(
              `  embeddings: ${info.symbols.toLocaleString()} of ${info.totalSymbols.toLocaleString()} symbol(s) have no vector yet under ${info.configuredModel}; backfilling (existing vectors kept)…`,
            )
          }
        },'''

def apply(path, old, new, tag):
    s = path.read_text()
    if new in s:
        print(f"  {tag}: already applied"); return
    if old not in s:
        print(f"  {tag}: ANCHOR NOT FOUND — needs manual review", file=sys.stderr); sys.exit(1)
    path.write_text(s.replace(old, new, 1))
    print(f"  {tag}: applied")

print("applying AB fixes")
apply(pi, old1, new1, "AB-1 coverage gate")
apply(pi, old2, new2, "AB-2 contains dedupe")
apply(cli, old3, new3, "AB-1b CLI message")
print("done")
