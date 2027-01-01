import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const dump = async (label: string, path: string, src: string) => {
  console.log(`\n==== ${label}`)
  const p: any = await ASTEngine.parseTree(path, src)
  let count = 0
  const walk = (n: any, d: number) => {
    if (count++ > 50) return
    console.log("  ".repeat(d) + n.type + " :: " + String(n.text ?? "").replace(/\n/g, "\\n").slice(0, 70))
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1)
  }
  walk(p.tree.rootNode, 0)
}
await dump("Java imports", "A.java", `package com.acme;
import com.acme.Service;
import static com.acme.Util.foo;
import java.util.List;
public class A {}
`)
await dump("Kotlin imports", "Main.kt", `package com.acme
import com.acme.Service
import com.acme.Util.foo
import java.util.List
fun main() {}
`)
await dump("Scala imports", "Main.scala", `package com.acme
import com.acme.Service
import java.util.List
object Main {}
`)
await dump("Groovy imports", "Main.groovy", `package com.acme
import com.acme.Service
import java.util.List
class Main {}
`)
