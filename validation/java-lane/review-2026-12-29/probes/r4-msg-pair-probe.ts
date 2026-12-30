import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const java = await facts("src/main/java/com/acme/OrderConsumer.java", `package com.acme;
public class OrderConsumer {
  @KafkaListener(topics = "orders")
  public void onOrder(String msg) {}
}
`)
const kotlin = await facts("src/main/kotlin/com/acme/OrderPublisher.kt", `package com.acme
class OrderPublisher(private val kafkaTemplate: KafkaTemplate<String, String>) {
  fun publish() { kafkaTemplate.send("orders", "payload") }
}
`)
const groovy = await facts("src/main/groovy/com/acme/OrderPublisher.groovy", `class OrderPublisher {
  def kafkaTemplate
  void publish() { kafkaTemplate.send("orders", "payload") }
}
`)
const scala = await facts("src/main/scala/com/acme/OrderPublisher.scala", `class OrderPublisher(kafkaTemplate: KafkaTemplate) {
  def publish(): Unit = { kafkaTemplate.send("orders", "payload") }
}
`)
const all: any[] = []
const add = (fs: any[], lang: string) => fs.forEach((f: any, i: number) => all.push({ id: `${lang}-${i}`, fact: f, language: lang }))
add(java, "java"); add(kotlin, "kotlin"); add(groovy, "groovy"); add(scala, "scala")
for (const f of all) console.log(`${f.language} ${f.fact.mechanism}/${f.fact.role} key=${JSON.stringify(f.fact.contractKey)}`)
console.log("links:", JSON.stringify(pairBridgeFacts(all).map((l: any) => `${l.mechanism} ${l.contractKey} ${l.defineLanguage}->${l.requestLanguage}`)))
