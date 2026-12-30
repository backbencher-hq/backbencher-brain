import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
// Kotlin producer: what does it emit?
const kt = await facts("src/main/kotlin/com/acme/P.kt", `class P(private val kafkaTemplate: KafkaTemplate<String, String>) { fun publish() { kafkaTemplate.send("orders", "x") } }\n`)
console.log("kotlin:", JSON.stringify(kt.map((f: any) => ({ m: f.mechanism, r: f.role, k: f.contractKey }))))
// Groovy producer with a listener (consumer) too
const gr = await facts("src/main/groovy/com/acme/P.groovy", `class P { def kafkaTemplate; void publish() { kafkaTemplate.send("orders", "x") } }\n`)
console.log("groovy:", JSON.stringify(gr.map((f: any) => ({ m: f.mechanism, r: f.role, k: f.contractKey }))))
// Java producer
const jv = await facts("src/main/java/com/acme/P.java", `public class P { void publish() { kafkaTemplate.send("orders", "x"); } }\n`)
console.log("java:", JSON.stringify(jv.map((f: any) => ({ m: f.mechanism, r: f.role, k: f.contractKey }))))
