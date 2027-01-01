import * as fs from "fs"
import * as path from "path"
import { ASTEngine } from "../../../../src/ast/engine"
import { RealTypeScriptAnalyzer } from "../../../../src/ast/real-typescript-analyzer"
// Real element-plus member importing its own workspace packages.
const R = process.env.HOME + "/bb_tests/repositories/element-plus"
const file = path.join(R, "packages/hooks/use-namespace/index.ts")
const content = fs.readFileSync(file, "utf8")
const parser = await ASTEngine.getParser("typescript" as any)
const tree = parser.parse(content)!
const analyzer = new RealTypeScriptAnalyzer()
const res: any = analyzer.analyze(tree.rootNode, content, file, {})
let ext = 0, total = 0
for (const r of res.relationships ?? []) {
  if (r.type !== "imports") continue
  total++
  const m = r.metadata ?? {}
  if (m.isExternalTarget === true) { ext++; console.log("EXTERNAL:", r.target, m.module) }
}
console.log(`imports rows=${total} external=${ext}`)
