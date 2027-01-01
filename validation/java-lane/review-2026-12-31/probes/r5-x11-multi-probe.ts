import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
const src = `package com.acme\nimport com.acme.Helper\nfun main() {}\n`
const parsed: any = await ASTEngine.parseTree("src/main/kotlin/com/acme/Main.kt", src)
const kt = extractBridgeFacts({ language: "kotlin", filePath: "src/main/kotlin/com/acme/Main.kt", content: src, tree: parsed.tree.rootNode })
const imps = kt.filter((f: any) => f.mechanism === "import-path")
console.log("facts:", imps.map((f: any, i: number) => `${i}: ${f.to?.name} from=${f.from?.file} to.file=${f.to?.file}`))
const rows = imps.map((f: any, i: number) => ({ id: `k${i}`, fact: f, language: "kotlin" }))
const known = new Set(["src/main/java/com/acme/Helper.java", "src/main/scala/com/acme/Helper.scala", "src/main/kotlin/com/acme/Main.kt", "src/main/groovy/com/acme/Helper.groovy"])
const pairs = pairBridgeFacts(rows, { knownFiles: known })
console.log("pairs:", JSON.stringify(pairs.map((p: any) => ({ k: p.contractKey, d: p.defineFactId, r: p.requestFactId, dl: p.defineLanguage, rl: p.requestLanguage }))))
