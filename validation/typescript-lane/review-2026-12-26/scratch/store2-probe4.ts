import { run, dump } from "./probe"
const cases: Array<[string,string,string]> = [
  ["fieldOwner", `import { C } from './c'\nconst c = new C()\nexport function f(){ return c.x }`, "probe.ts"],
  ["fieldOwner2", `import { C } from './c'\nexport function f(c: C){ return c.x }`, "probe.ts"],
  ["barrelImports", `export { pop } from './context.js'\nexport * from './m'`, "probe.ts"],
  ["inlineTypeAlias", `import { Foo as Bar } from './m'\nexport function f(x: Bar){ return x }`, "probe.ts"],
]
for (const [n, src] of cases) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n, "\n  IMPORTS", JSON.stringify((res as any).imports))
  const d = dump(res)
  for (const r of d.rels) console.log("  ", r.type, JSON.stringify(r.from), "->", JSON.stringify(r.to), JSON.stringify(r.meta))
}
