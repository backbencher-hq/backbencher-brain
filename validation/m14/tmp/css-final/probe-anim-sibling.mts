/**
 * THE SHAPE: `animation: <name>` whose `@keyframes` this file does not declare.
 *
 * Three populations, all measured by EXECUTION on the real analyzer:
 *   A  @keyframes IS here                  -> expect a `uses` edge (control)
 *   B  @keyframes is in a SIBLING file     -> is a row emitted at all? if not, SILENT DROP
 *   C  @keyframes exists NOWHERE           -> same question, the priced-non-resolution class
 *   D  control: a planted DEFECT (name matches nothing in-file) must be VISIBLE as B
 *      if the instrument can see it -- B and C are the two the analyzer actually does.
 */
import { writeFileSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const root = mkdtempSync(path.join(tmpdir(), "css-anim-"))
const write = (n: string, s: string) => { const p = path.join(root, n); writeFileSync(p, s); return p }

const sib = write("sibling.css", `@keyframes sibonly { from { opacity: 0 } to { opacity: 1 } }\n`)
const main = write("main.css", [
  `@keyframes here { from { opacity: 0 } to { opacity: 1 } }`,
  `.a { animation: here 1s; }`,        // A: control, must fire
  `.b { animation: sibonly 1s; }`,     // B: declared in a sibling file
  `.c { animation: nowhere 1s; }`,     // C: declared nowhere
  `.d { animation: here, nowhere 2s; }`, // E: shorthand LIST, one real one not
  ``,
].join("\n"))

const count = (rels: any[], sel: string) => rels.filter(r => r.source === sel).map(r => `${r.type}->${r.target}`)

;(async () => {
  const r = await parseFile(main, "repo", { projectRoot: root } as any)
  const rels = (r.relationships ?? []) as any[]
  const anim = rels.filter(x => (x.metadata ?? {}).isAnimationRef === true)
  for (const sel of [".a", ".b", ".c", ".d"]) {
    console.log(`${sel.padEnd(4)} animation rows: ${count(anim, sel).join(" | ") || "(NONE EMITTED)"}`)
  }
  console.log(`\nanimation rows total: ${anim.length}`)
  console.log(`sibling file declares sibonly: ${/@keyframes sibonly/.test(readFileSync(sib, "utf8"))}`)
  console.log(`main file declares sibonly:    ${/@keyframes sibonly/.test(readFileSync(main, "utf8"))}`)
})()
