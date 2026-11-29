/** What does `Kleisli[F, B, *]` parse to, and why does `*` become a target? */
import { resolve } from "node:path"
const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const CASES = ["def f(x: Kleisli[F, B, *]): Int = 1", "type T = F[Resource[F, *]]", "def g: F[*] = ???", "class C[F[_]]"]
for (const src of CASES) {
  const { tree } = await ASTEngine.parseTree("/tmp/x.scala", src)
  const out: string[] = []
  const walk = (n: any, d = 0) => {
    if (d > 4) return
    out.push(`${"  ".repeat(d)}${n.type} ${JSON.stringify(n.text).slice(0, 45)}`)
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1)
  }
  walk(tree.rootNode)
  console.log(`\n### ${src}`)
  console.log(out.slice(1, 18).join("\n"))
}
