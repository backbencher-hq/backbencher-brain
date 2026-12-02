/**
 * CSS LANE — does a NAME/SPELLING decide an edge where a DECLARATION should have decided?
 *
 * Three cases, each measured by EXECUTION against the real analyzer (no reading):
 *   A. `@keyframes spin` + `animation: spin` in ONE file  -> edge?
 *   B. `@keyframes spin` in a SIBLING file, `animation: spin` here -> edge? cause? external?
 *   C. `var(--x)` where this file sets `--x` vs where it never does -> SAME class or two?
 *   D. `@property --x` in a sibling file, `var(--x)` here -> edge?
 */
import { writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const root = mkdtempSync(path.join(tmpdir(), "css-probe-"))
const A = path.join(root, "a.css")
const B = path.join(root, "b.css")
writeFileSync(A, `@keyframes spin { from { opacity: 0 } to { opacity: 1 } }\n.a { animation: spin 1s; }\n.b { animation: nowhere 1s; }\n.c { animation: declaredsib 1s; }\n`)
writeFileSync(B, `@property --sibprop { syntax: '<color>'; inherits: false; initial-value: red; }\n@keyframes declaredsib { from { opacity: 0 } to { opacity: 1 } }\n`)
const C = path.join(root, "c.css")
writeFileSync(C, `.x { --declared: 1px; width: var(--declared); height: var(--undeclared); }\n`)

const dump = (label: string, r: any) => {
  console.log(`\n=== ${label} ===`)
  const rels = (r.relationships ?? []) as any[]
  for (const rel of rels) {
    console.log(`  ${rel.type.padEnd(10)} ${String(rel.source).padEnd(22)} -> ${JSON.stringify(rel.target)}  line=${rel.line_number}  md=${JSON.stringify(rel.metadata ?? {})}`)
  }
  if (rels.length === 0) console.log("  (no relationships)")
}
;(async () => {
  for (const [label, f] of [["A/b: keyframes local vs sibling", A], ["C: var declared vs not", C]] as const) {
    const r = await parseFile(f, "repo", { projectRoot: root } as any)
    dump(label, r)
  }
})()
