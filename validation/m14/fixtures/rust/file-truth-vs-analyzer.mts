/**
 * ONE-FILE TRUTH PROBE — run the analyzer and every rust truth oracle over the SAME file and print the
 * two sides, so a MISSING/unexplained row from `differential.ts` can be read on its own.
 *
 *   npx tsx validation/m14/fixtures/rust/file-truth-vs-analyzer.mts <file.rs> [targetFilter]
 *
 * Why this exists: `differential.ts` samples 60 files per corpus and ROTATES the sample, so the shape
 * behind a MISSING row changes from run to run. Three TRUTH-side defects were found in the 2026-11-27
 * pass this way (see `validation/m14/verification/RUST-STATE.md` §4) — each of them a permissive
 * mirror that a rotating sample kept hiding. A single-file view is what turns "MISSING=2" into a line
 * of Rust.
 *
 * SCOPE, stated so the output is not over-read: this probe calls the CALLS / USES / REFERENCES /
 * CONTAINS / MODULE / BOUND / RENDERS oracles — the five DEFECTS the 2026-11-27 sweep found were all in
 * those. `imports`, `exports` and `overrides` truth is derived elsewhere in `differential.ts`, so every
 * such analyzer row prints as EXTRA here and is NOT a disagreement: read MISSING rows, and read EXTRA
 * rows only for the labels this file derives.
 */
import { readFile } from "node:fs/promises"
import { ASTEngine, getParser } from "../../../../src/ast/engine"
import { deriveRustEdges, deriveRustBareUses, deriveRustDeclaredTypeRefs } from "../../../../script/m14/differential"
import { deriveRustModuleImportsTruth, deriveRustGenericBoundRefsTruth } from "../../../../script/m14/oracles/rust-module-and-bounds"
import { deriveRustContainsTruth } from "../../../../script/m14/oracles/rust-contains"
import { deriveRustRendersTruth } from "../../../../script/m14/oracles/rust-renders"

const file = process.argv[2]
const filter = process.argv[3] ?? ""
if (!file) {
  console.error("usage: file-truth-vs-analyzer.mts <file.rs> [targetFilter]")
  process.exit(2)
}

const src = await readFile(file, "utf8")
const res: any = await (ASTEngine as any).parseFile(file, src, {} as any)
const rows: any[] = res?.relationships ?? res?.ast?.relationships ?? []
const analyzer = rows.map((r: any) => ({
  label: String(r.label ?? r.type),
  from: String(r.source ?? r.sourceName ?? ""),
  target: String(r.targetName ?? r.target ?? ""),
}))
const keep = (e: { target: string }) => !filter || e.target.includes(filter)
analyzer.filter(keep).forEach((e: any) => console.log(`ANALYZER  ${e.label.padEnd(12)} ${e.from || "(file)"} -> ${e.target}`))

const parser = await getParser("rust" as any)
const tree = parser.parse(src)
const truthAll = [
  ...deriveRustEdges(tree.rootNode, true),
  ...deriveRustBareUses(tree.rootNode),
  ...deriveRustDeclaredTypeRefs(tree.rootNode, true),
  ...deriveRustModuleImportsTruth(tree.rootNode),
  ...deriveRustGenericBoundRefsTruth(tree.rootNode),
  ...deriveRustContainsTruth(tree.rootNode),
  ...deriveRustRendersTruth(tree.rootNode),
]
// The FILTER narrows what is PRINTED only: the MISSING/EXTRA diff has to run over both sides whole,
// or a filter turns every row outside it into a false EXTRA (that is how this probe first read).
const truth = truthAll.filter(keep)
truth.forEach((e) => console.log(`TRUTH     ${String(e.label).padEnd(12)} ${e.from} -> ${e.target}`))
const truthKeys = new Set(truthAll.map((e) => `${e.label}|${e.target}`))
const anKeys = new Set(analyzer.map((e) => `${e.label}|${e.target}`))
const DERIVED = new Set(["calls", "uses", "references", "contains", "instantiates", "extends", "implements", "decorates", "mixes_in", "part_of", "renders"])
for (const k of truthKeys) if (!anKeys.has(k)) console.log(`MISSING   ${k}`)
for (const k of anKeys) if (!truthKeys.has(k) && DERIVED.has(k.split("|")[0])) console.log(`EXTRA     ${k}`)
tree.delete?.()
