import { ASTEngine } from "../../../src/ast/engine"
import { readFileSync, existsSync } from "node:fs"
import * as path from "node:path"
const p = "/home/ishaq2321/bb_tests/repositories/Exposed/docs/api/exposed-core/index.html"
const content = readFileSync(p, "utf8")
const repo = "/home/ishaq2321/bb_tests/repositories/Exposed"
const r:any = await ASTEngine.parseFile(p, content, { projectRoot: repo } as any)
for (const e of (r.relationships??[])) {
  if (e.type!=="uses" && e.type!=="imports") continue
  const md=e.metadata??{}
  const t=String(e.target)
  if (t.includes("/")) {
    const abs = path.isAbsolute(t) ? t : path.resolve(path.dirname(p), t)
    const exists = existsSync(abs)
    const rel = path.relative(repo, abs)
    const hasClaim = !!(md.importProjectFile || md.sourcePathClaim)
    console.log(`exists=${exists?"Y":"n"} claim=${hasClaim?"Y":"n"} ${JSON.stringify(t)}  rel=${rel}`)
  }
}
