import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { ASTEngine } from "../../../../src/ast/engine"
import { RealTypeScriptAnalyzer } from "../../../../src/ast/real-typescript-analyzer"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "r5-ws-"))
const root = path.join(tmp, "repo")
fs.mkdirSync(path.join(root, "packages", "hooks", "src"), { recursive: true })
fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "repo-root", private: true, workspaces: ["packages/*"] }))
fs.writeFileSync(path.join(root, "packages", "hooks", "package.json"), JSON.stringify({ name: "@fixture/hooks", private: true }))
fs.writeFileSync(path.join(root, "packages", "hooks", "src", "index.ts"), `export function useNamespace(name: string) { return { name } }\n`)
const consumer = path.join(root, "packages", "hooks", "src", "consumer.ts")
fs.writeFileSync(consumer, `import { useNamespace } from "@fixture/hooks"\nimport { extFn } from "some-external-pkg"\nexport function run(){ return useNamespace("x") + extFn() }\n`)

const mod: any = await import("../../../../src/ast/project-index")
const parser = await ASTEngine.getParser("typescript" as any)
const idxFiles = [path.join(root, "packages", "hooks", "src", "index.ts"), consumer]
const projectIndex = await mod.buildProjectIndexFromDisk(path.join(process.cwd(), "wasm", "tree-sitter-typescript.wasm"), idxFiles, mod.TYPESCRIPT_DECLARATION_SPEC)
mod.buildResolutionTables(projectIndex)
projectIndex.complete = true
console.log("index complete=", projectIndex.complete, "counts:", [...projectIndex.symbolCounts.entries()], "modules:", [...projectIndex.modules].slice(0,5))

const src = fs.readFileSync(consumer, "utf8")
const tree = parser.parse(src)!
const analyzer = new RealTypeScriptAnalyzer()
const res: any = analyzer.analyze(tree.rootNode, src, consumer, { projectIndex })
for (const r of res.relationships ?? []) if (["imports","calls"].includes(r.type)) console.log(r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
