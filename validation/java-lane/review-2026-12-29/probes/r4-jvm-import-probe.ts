/**
 * r4-jvm-import-probe.ts — JVM dotted imports: does the NEW plane emit an import-path fact
 * for `import com.acme.Service;` (Java/Kotlin) and does the evidence plane still mark
 * cross-family edges? JAVA-W4-X-11.
 */
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const kt = await facts("src/main/kotlin/com/acme/Main.kt", `package com.acme
import com.acme.Service
fun main() { Service().run() }
`)
const jv = await facts("src/main/java/com/acme/Main.java", `package com.acme;
import com.acme.Service;
public class Main { void go() { new Service().run(); } }
`)
console.log("kotlin facts:", JSON.stringify(kt.map((f: any) => `${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} -> ${f.to?.name}`)))
console.log("java facts:", JSON.stringify(jv.map((f: any) => `${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} -> ${f.to?.name}`)))
