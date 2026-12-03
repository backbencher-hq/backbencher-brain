/** The exact row the fixture's `.undeclared` rule now emits — bare spelling or invented scope? */
import { parseFile } from "../../../../src/ast/pool-worker"
import * as path from "node:path"
const abs = path.resolve("validation/m14/fixtures/css/keyframes-and-animation-uses.css")
const r: any = await parseFile(abs, "fixtures", { projectRoot: path.resolve("validation/m14/fixtures") } as any)
for (const x of (r.relationships ?? []) as any[]) {
  const md = (x.metadata ?? {}) as any
  if (md.isAnimationRef === true) console.log(`  ${x.source}  ->  ${x.target}   line=${x.line_number}  external=${md.isExternalTarget === true}`)
}
