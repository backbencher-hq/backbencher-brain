import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const dump = async (label: string, path: string, src: string, max = 45) => {
  console.log(`\n==== ${label}`)
  const p: any = await ASTEngine.parseTree(path, src)
  let count = 0
  const walk = (n: any, d: number) => {
    if (count++ > max) return
    console.log("  ".repeat(d) + n.type + " :: " + String(n.text ?? "").replace(/\n/g, "\\n").slice(0, 90))
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1)
  }
  walk(p.tree.rootNode, 0)
}
await dump("Java static + wildcard", "A.java", `package com.acme;
import static com.acme.Util.foo;
import com.acme.*;
import com.acme.Service;
public class A {}
`)
await dump("Kotlin alias/wildcard/single", "Main.kt", `package com.acme
import com.acme.Service as Svc
import com.acme.*
import Service
import com.acme.Util.foo
fun main() {}
`)
await dump("Scala member/wildcard/rename/brace", "Main.scala", `package com.acme
import com.acme.Service
import com.acme.Util.foo
import com.acme.Widget._
import com.acme.{Alpha, Beta}
object Main {}
`)
await dump("Groovy static/wildcard/alias", "Main.groovy", `package com.acme
import static com.acme.Util.foo
import com.acme.*
import com.acme.Service as Svc
class Main {}
`)
