/**
 * r5-x11-audit-probe.ts — audit the wave-5 X-11 JVM import-path facts (lead commit 39529106d):
 *  A. both src/main/java and src/main/scala hold the type → two candidates, does pairing link both?
 *  B. a test root importing a main-root class (test/kotlin → main/java)
 *  C. flat `java/com/acme/Service.java` layout (root has no parent dir)
 *  D. same-language import (Kotlin → Kotlin) — expected no candidate (no cross-family link)
 *  E. paired with census: what does pairBridgeFacts do with multiple existing candidates?
 */
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const show = (label: string, fs: any[]) => {
  console.log(`\n== ${label}`)
  const imps = fs.filter((f: any) => f.mechanism === "import-path")
  for (const f of imps) console.log(`   ${f.from?.file} -> ${f.to?.name} | ${f.witness}`)
  if (imps.length === 0) console.log("   (no import-path fact)")
}

// A. Kotlin file imports a type that exists under both java and scala roots
{
  const kt = await facts("src/main/kotlin/com/acme/Main.kt", `package com.acme\nimport com.acme.Helper\nfun main() {}\n`)
  show("A. Kotlin import; candidates java+scala", kt)
  const pair = pairBridgeFacts(
    kt.filter((f: any) => f.mechanism === "import-path").map((f: any, i: number) => ({ id: `k${i}`, fact: f, language: "kotlin" })),
    { knownFiles: new Set(["src/main/java/com/acme/Helper.java", "src/main/scala/com/acme/Helper.scala", "src/main/kotlin/com/acme/Main.kt"]) },
  )
  console.log("   links (both candidates exist):", JSON.stringify(pair.map((l: any) => `${l.mechanism} ${l.defineLanguage}->${l.requestLanguage} key=${l.contractKey}`)))
}
// B. test root importing a main-root class
{
  const kt = await facts("src/test/kotlin/com/acme/MainTest.kt", `package com.acme\nimport com.acme.Service\nclass MainTest {}\n`)
  show("B. test Kotlin import of a main Java class", kt)
}
// C. flat java/ layout
{
  const jv = await facts("java/com/acme/Use.java", `package com.acme;\nimport com.acme.util.Helper;\nclass Use {}\n`)
  show("C. flat java/com/acme layout", jv)
}
// D. Kotlin -> Kotlin
{
  const kt = await facts("src/main/kotlin/com/acme/Main.kt", `package com.acme\nimport com.acme.util.Helper\nfun main() {}\n`)
  show("D. Kotlin import (same-family only candidate)", kt)
}
// E. Java file under src/main/java with a sibling test root java
{
  const jv = await facts("src/test/java/com/acme/UseTest.java", `package com.acme;\nimport com.acme.util.Helper;\nclass UseTest {}\n`)
  show("E. test Java import -> candidates under src/test/*", jv)
}
