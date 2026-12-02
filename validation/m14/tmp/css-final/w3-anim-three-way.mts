/**
 * THE THREE-WAY, WITH ITS NEGATIVE CONTROL — the exact experiment that proved the asymmetry.
 *
 *   1 declared in THIS file           -> must emit a RESOLVED edge (control: must fire)
 *   2 declared NOWHERE                -> must now emit a PRICED edge (the fix)
 *   3 only keywords                   -> must emit NOTHING (the negative control that stops the
 *                                        fix from fabricating `ease-in` / `infinite` references)
 *   4 declared in a SIBLING file      -> must emit a PRICED edge, and the project answers it
 *
 * A run that passes 1 but not 3 has "fixed" the drop by inventing edges. The instrument refuses
 * to report unless all four hold.
 */
import { writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const root = mkdtempSync(path.join(tmpdir(), "w3-3way-"))
writeFileSync(path.join(root, "sib.css"), `@keyframes sibkf { from { opacity: 0 } to { opacity: 1 } }\n`)
const main = path.join(root, "main.css")
writeFileSync(main, [
  `@keyframes local { from { opacity: 0 } to { opacity: 1 } }`,
  `.a { animation: local 2s ease-in infinite; }`,          // 1 + keywords
  `.b { animation: declared-nowhere 1s; }`,                 // 2
  `.c { animation: 3s steps(4, end) ease-in-out alternate both; }`, // 3 only keywords
  `.d { animation: sibkf 1s linear; }`,                     // 4 sibling
  `.e { animation-timing-function: ease; }`,                // 3b a keyword-only property
].join("\n"))

const r: any = await parseFile(main, "repo", { projectRoot: root } as any)
const rows = ((r.relationships ?? []) as any[]).filter((x: any) => (x.metadata ?? {}).isAnimationRef === true)
const of = (sel: string) => rows.filter((x: any) => x.source === sel)

const cases = [
  { sel: ".a", want: 1, name: "declared in THIS file", mustBeExternal: false },
  { sel: ".b", want: 1, name: "declared NOWHERE", mustBeExternal: true },
  { sel: ".c", want: 0, name: "only keywords (NEGATIVE CONTROL)", mustBeExternal: false },
  { sel: ".d", want: 1, name: "declared in a SIBLING file", mustBeExternal: true },
  { sel: ".e", want: 0, name: "timing-function property only (NEGATIVE CONTROL)", mustBeExternal: false },
]
let ok = true
console.log(`THREE-WAY + CONTROLS\n`)
for (const c of cases) {
  const got = of(c.sel)
  const n = got.length
  const ext = got.every((x: any) => (x.metadata ?? {}).isExternalTarget === true)
  let pass = n === c.want
  if (pass && c.mustBeExternal) pass = ext && n > 0
  if (pass && c.want > 0 && !c.mustBeExternal) pass = !ext
  if (!pass) ok = false
  console.log(`  ${pass ? "PASS" : "FAIL"}  ${c.sel}  ${c.name}`)
  console.log(`        want ${c.want} row(s)${c.mustBeExternal ? ", marked external" : ""} · got ${n}${n ? ` -> ${got.map((x: any) => x.target.split("::").pop() + ((x.metadata ?? {}).isExternalTarget ? " [EXT]" : " [RESOLVED]")).join(", ")}` : ""}`)
}
console.log()
console.log(ok
  ? "VERDICT: the unresolved reference now emits and is PRICED, keywords still emit nothing."
  : "VERDICT: FAIL — the fix either drops the reference or fabricates one from a keyword.")
process.exit(ok ? 0 : 5)
