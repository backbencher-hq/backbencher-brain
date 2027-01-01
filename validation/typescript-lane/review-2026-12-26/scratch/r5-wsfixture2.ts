import * as fs from "fs"
import * as path from "path"
import { ASTEngine } from "../../../../src/ast/engine"
import { RealTypeScriptAnalyzer } from "../../../../src/ast/real-typescript-analyzer"
const fixtureDir = "validation/m14/fixtures/typescript/workspace-package-imports"
const consumer = path.join(process.cwd(), fixtureDir, "consumer.ts")
const utils = path.join(process.cwd(), fixtureDir, "utils.ts")
const mod: any = await import("../../../../src/ast/project-index")
const projectIndex = await mod.buildProjectIndexFromDisk(path.join(process.cwd(), "wasm", "tree-sitter-typescript.wasm"), [consumer, utils], undefined)
mod.buildResolutionTables(projectIndex)
;projectIndex.complete = true
const content = fs.readFileSync(consumer, "utf8")
const parser = await ASTEngine.getParser("typescript" as any)
const tree = parser.parse(content)!
const analyzer = new RealTypeScriptAnalyzer()
const res: any = analyzer.analyze(tree.rootNode, content, consumer, { projectIndex })
console.log("counts:", [...projectIndex.symbolCounts.entries()])
for (const r of res.relationships ?? []) {
  const m = r.metadata ?? {}
  if (r.type === "imports" || r.type === "calls" || m.importedBinding || m.isExternalTarget || m.resolvedViaProjectIndex)
    console.log(r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), "isExt=", m.isExternalTarget, "impBinding=", JSON.stringify(m.importedBinding), "resolved=", m.resolvedViaProjectIndex, "notDeclared=", m.projectIndexItemNotDeclared)
}
