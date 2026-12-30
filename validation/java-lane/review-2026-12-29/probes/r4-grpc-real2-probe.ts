import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const path = "/home/ishaq2321/bb_tests/measure/m20-c2-snapshots/intellij_community/platform/execution-process-mediator/common/gen/com/intellij/execution/process/mediator/common/rpc/ProcessManagerGrpc.java"
const src = readFileSync(path, "utf8")
const parsed: any = await ASTEngine.parseTree("ProcessManagerGrpc.java", src)
const facts = extractBridgeFacts({ language: "java", filePath: "ProcessManagerGrpc.java", content: src, tree: parsed.tree.rootNode })
const by = new Map<string, number>()
for (const f of facts) by.set(f.mechanism, (by.get(f.mechanism) ?? 0) + 1)
console.log("counts:", JSON.stringify([...by]))
console.log("generated-code:", JSON.stringify(facts.filter((f: any) => f.mechanism === "generated-code").map((f: any) => `${f.contractKey} -> ${f.to?.name}`)))
console.log("any Source: annotation fact:", JSON.stringify(facts.filter((f: any) => String(f.witness ?? "").includes("proto")).map((f: any) => f.witness?.slice(0, 80))))
