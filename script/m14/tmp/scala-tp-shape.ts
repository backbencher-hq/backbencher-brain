/** Shape probe: every scala type-parameter wrapper form the pinned wasm build produces. */
import { resolve } from "node:path"
const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const CASES = [
  `trait S[F[_]] { def run[T](t: T): F[T] }`,
  `class A[-T, +U]`,
  `def f[X <: AnyRef](x: X): X = x`,
  `class B[T: Ordering, U: Show : Eq]`,
  `enum E[K, V] { case P }`,
  `class C[+CC[X] <: Iterable[X]]`,
  `given [T](using o: Ordering[T]): Ordering[List[T]] with { def compare(a: List[T], b: List[T]) = 0 }`,
]
for (const src of CASES) {
  const { tree } = await ASTEngine.parseTree("/tmp/x.scala", src)
  const tps = (function find(n: any): any {
    if (n.type === "type_parameters") return n
    for (let i = 0; i < n.namedChildCount; i++) { const r = find(n.namedChild(i)); if (r) return r }
    return null
  })(tree.rootNode)
  console.log(`\n### ${src}`)
  if (!tps) { console.log("  (no type_parameters)"); continue }
  for (let i = 0; i < tps.namedChildCount; i++) {
    const c = tps.namedChild(i)
    const inner = c.type === "identifier" ? "" : ` -> [${c.namedChildren.map((x:any)=>x.type).join(",")}]`
    console.log(`  ${c.type}: ${JSON.stringify(c.text).slice(0,60)}${inner}`)
  }
}
