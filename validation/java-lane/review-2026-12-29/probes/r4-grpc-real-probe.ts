import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const path = "/home/ishaq2321/bb_tests/measure/m20-c2-snapshots/intellij_community/platform/execution-process-mediator/common/gen/com/intellij/execution/process/mediator/common/rpc/ProcessManagerGrpc.java"
const src = readFileSync(path, "utf8")
const parsed: any = await ASTEngine.parseTree("ProcessManagerGrpc.java", src)
const facts = extractBridgeFacts({ language: "java", filePath: "ProcessManagerGrpc.java", content: src, tree: parsed.tree.rootNode })
for (const f of facts) console.log(`${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} w=${String(f.witness ?? "").slice(0, 90)}`)
