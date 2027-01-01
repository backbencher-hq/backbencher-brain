import * as fs from "fs"
import { ASTEngine } from "../../../../src/ast/engine"
import { RealTypeScriptAnalyzer } from "../../../../src/ast/real-typescript-analyzer"
const fixtureDir = "validation/m14/fixtures/typescript/workspace-package-imports"
const content = fs.readFileSync(fixtureDir + "/consumer.ts", "utf8")
const parser = await ASTEngine.getParser("typescript" as any)
const tree = parser.parse(content)!
const analyzer = new RealTypeScriptAnalyzer()
const res: any = analyzer.analyze(tree.rootNode, content, process.cwd() + "/" + fixtureDir + "/consumer.ts", {})
for (const r of res.relationships ?? []) {
  const m = r.metadata ?? {}
  if (r.type === "imports" || r.type === "calls" || m.importedBinding || m.isExternalTarget || m.resolvedViaProjectIndex)
    console.log(r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), "isExt=", m.isExternalTarget, "impBinding=", JSON.stringify(m.importedBinding), "resolved=", m.resolvedViaProjectIndex, "notDeclared=", m.projectIndexItemNotDeclared)
}
