/** KOTLIN annotation GRAMMAR MAP — where does an annotation sit, and is the argument separable? */
import { getParser } from "../src/ast/engine"
const CASES = [
  `@Test fun f() {}`,
  `@Suppress("X") class A`,
  `@Foo @Bar class Multi`,
  `@org.junit.Test class Fq`,
  `class C { @JvmStatic fun m() {} }`,
  `@Inject val x: Foo = Foo()`,
  `class D(@Inject val x: Foo)`,
  `@OptIn(ExperimentalApi::class) fun g() {}`,
  `fun h(l: List<@NonNull String>) {}`,
  `@file:Suppress("Y") package p`,
]
function dump(n: any, depth = 0): void {
  const pad = "  ".repeat(depth)
  const t = String(n.text ?? "").replace(/\n/g, "\\n")
  console.log(`${pad}${n.type}${t.length < 46 ? ` "${t}"` : ""}`)
  for (let i = 0; i < n.namedChildCount; i++) dump(n.namedChild(i), depth + 1)
}
async function main() {
  const p = await getParser("kotlin")
  for (const src of CASES) {
    const t = p.parse(src)
    console.log(`\n=== ${src}`)
    dump(t.rootNode, 1)
  }
}
main()
