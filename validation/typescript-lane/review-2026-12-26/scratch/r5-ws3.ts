import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { ASTEngine } from "../../../../src/ast/engine"
import { RealTypeScriptAnalyzer } from "../../../../src/ast/real-typescript-analyzer"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "r5-ws-"))
const root = path.join(tmp, "repo")
for (const p of ["hooks", "utils"]) fs.mkdirSync(path.join(root, "packages", p, "src"), { recursive: true })
fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "repo-root", private: true, workspaces: ["packages/*"] }))
fs.writeFileSync(path.join(root, "packages", "hooks", "package.json"), JSON.stringify({ name: "@fixture/hooks", private: true }))
fs.writeFileSync(path.join(root, "packages", "utils", "package.json"), JSON.stringify({ name: "@fixture/utils", private: true }))
fs.writeFileSync(path.join(root, "packages", "utils", "src", "index.ts"), `export function helperUtil(name: string) { return name }\n`)
const consumer = path.join(root, "packages", "hooks", "src", "consumer.ts")
fs.writeFileSync(consumer, `import { helperUtil } from "@fixture/utils"\nimport { extFn } from "some-external-pkg"\nexport function run(){ return helperUtil("x") + extFn() }\n`)

const mod: any = await import("../../../../src/ast/project-index")
const parser = await ASTEngine.getParser("typescript" as any)
const idxFiles = [path.join(root, "packages", "utils", "src", "index.ts"), consumer]
const projectIndex = await mod.buildProjectIndexFromDisk(path.join(process.cwd(), "wasm", "tree-sitter-typescript.wasm"), idxFiles, mod.TYPESCRIPT_DECLARATION_SPEC)
mod.buildResolutionTables(projectIndex)
projectIndex.complete = true

const src = fs.readFileSync(consumer, "utf8")
const tree = parser.parse(src)!
const analyzer = new RealTypeScriptAnalyzer()
const res: any = analyzer.analyze(tree.rootNode, src, consumer, { projectIndex })
for (const r of res.relationships ?? []) if (["imports","calls"].includes(r.type)) console.log(r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), "isExt=", r.metadata?.isExternalTarget, "reason=", r.metadata?.externalReason, "spec=", r.metadata?.externalSpecifier, "resolved=", r.metadata?.resolvedViaProjectIndex)

console.log("--- full import metadata ---")
for (const r of res.relationships ?? []) if (r.type === "imports") console.log(JSON.stringify(r.target), JSON.stringify(r.metadata))
