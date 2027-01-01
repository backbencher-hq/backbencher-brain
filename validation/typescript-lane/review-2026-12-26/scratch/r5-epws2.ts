import * as fs from "fs"
import * as path from "path"
import { ASTEngine } from "../../../../src/ast/engine"
import { RealTypeScriptAnalyzer } from "../../../../src/ast/real-typescript-analyzer"
const R = process.env.HOME + "/bb_tests/repositories/element-plus"
for (const rel of ["packages/components/form/src/form.ts", "packages/components/dialog/src/dialog.ts", "packages/components/select/src/useSelect.ts"]) {
  const file = path.join(R, rel)
  const content = fs.readFileSync(file, "utf8")
  const parser = await ASTEngine.getParser("typescript" as any)
  const tree = parser.parse(content)!
  const analyzer = new RealTypeScriptAnalyzer()
  const res: any = analyzer.analyze(tree.rootNode, content, file, {})
  const rows = (res.relationships ?? []).filter((r: any) => r.type === "imports")
  const ext = rows.filter((r: any) => r.metadata?.isExternalTarget === true)
  console.log(`== ${rel}: imports=${rows.length} external=${ext.length}`, ext.slice(0, 12).map((r: any) => r.target).join(","))
}
