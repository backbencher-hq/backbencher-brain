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
  for (const f of imps) console.log(`   -> ${f.to?.name}`)
  if (imps.length === 0) console.log("   (no import-path fact)")
}
// 1. test Kotlin imports a MAIN Java class (Gradle/Maven: test depends on main)
show("1. src/test/kotlin imports main com.acme.Service",
  await facts("src/test/kotlin/com/acme/MainTest.kt", `package com.acme\nimport com.acme.Service\nclass MainTest {}\n`))
// 2. shared root `src/com/acme/Use.kt` imports `src/com/acme/Helper.java`
show("2. shared root src/com/acme (kotlin imports java)",
  await facts("src/com/acme/Use.kt", `package com.acme\nimport com.acme.Helper\nfun use() {}\n`))
// 3. flat `java/com/acme` root (kotlin imports java sibling under same root)
show("3. flat java/ root (kotlin crawls?)",
  await facts("src/main/kotlin/com/acme/Main.kt", `package com.acme\nimport com.acme.Helper\nfun main() {}\n`))
// 4. multiple existing candidates: both src/main/java/.../Helper.java and src/main/scala/.../Helper.scala
{
  const kt = await facts("src/main/kotlin/com/acme/Main.kt", `package com.acme\nimport com.acme.Helper\nfun main() {}\n`)
  const known = new Set(["src/main/java/com/acme/Helper.java", "src/main/scala/com/acme/Helper.scala", "src/main/kotlin/com/acme/Main.kt"])
  const pairs = pairBridgeFacts(kt.filter((f: any) => f.mechanism === "import-path").map((f: any, i: number) => ({ id: `k${i}`, fact: f, language: "kotlin" })), { knownFiles: known })
  console.log("\n== 4. both java+scala candidates exist -> links:", JSON.stringify(pairs.map((p: any) => `${p.defineLanguage}->${p.requestLanguage} ${p.contractKey}`)))
}
// 5. same root `src/main/java` + `src/main/kotlin` where Kotlin root file imports java (lead's case)
// already covered by gate arm.
