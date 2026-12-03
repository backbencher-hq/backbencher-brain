/**
 * WHAT DOES THE ANALYZER ACTUALLY SEE in an `animation` shorthand?
 *
 * Before changing the emission gate, measure the token stream: which nodes arrive as
 * `plain_value`/`identifier`/`string_value`, so a keyword filter is built from the GRAMMAR's
 * output rather than from a guessed word list.
 */
import { writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const root = mkdtempSync(path.join(tmpdir(), "w3-tok-"))
const p = path.join(root, "s.css")
writeFileSync(p, [
  `@keyframes spin { from { opacity: 0 } to { opacity: 1 } }`,
  `.a { animation: spin 2s ease-in infinite; }`,
  `.b { animation: ghost 1.5s linear 200ms alternate both; }`,
  `.c { animation-name: ghost2; }`,
  `.d { animation: 3s steps(4, end) fadein cubic-bezier(0.1, 0.2, 0.3, 1); }`,
  `.e { animation-timing-function: ease; animation-iteration-count: infinite; }`,
].join("\n"))
const r: any = await parseFile(p, "repo", { projectRoot: root } as any)
for (const x of (r.relationships ?? []) as any[]) {
  const md = (x.metadata ?? {}) as any
  if (md.isAnimationRef === true) console.log(`  EDGE ${x.source} -> ${x.target}`)
}
console.log("total animation rows:", ((r.relationships ?? []) as any[]).filter((x: any) => (x.metadata ?? {}).isAnimationRef === true).length)
