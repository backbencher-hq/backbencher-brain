import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["powerExpr", `const x = 2 ** 3`],
  ["optionalChainedCall", `class A { m(){} }\nfunction f(a: A){ a?.m?.() }`],
  ["nestedNamedFnExpr", `function outer(){ return { run() { function inner() { helper() } } } }\nfunction helper(){}`],
  ["methodPropHolder", `const obj = { run: function() { helper() } }\nfunction helper(){}`],
  ["arrowPropHolder", `const obj = { run: () => helper() }\nfunction helper(){}`],
  ["asConstChain", `const obj = { run: () => helper() } as const\nfunction helper(){}`],
  ["satChain", `const obj = { run: () => helper() } satisfies X\nfunction helper(){}\ninterface X {}`],
  ["parenChain", `const obj = ({ run: () => helper() })\nfunction helper(){}`],
  ["exportConstArrow", `export const run = () => helper()\nfunction helper(){}`],
  ["asyncArrow", `const run = async () => { return helper() }\nfunction helper(){}`],
  ["requireChildProcess", `const { execSync } = require("child_process")\nfunction f(){ execSync("ls") }`],
  ["dynamicImportChild", `async function f(){ await import("child_process") }`],
  ["implementsMethod", `interface I { m(): void }\nclass C implements I { m(){} }`],
  ["implementsMethodNoKeyword", `interface I { m(): void }\nclass C implements I { m(){} }`],
  ["classExtendsGenericDotted", `class C extends Ns.Base {}`],
  ["interfaceExtendsDotted", `interface I extends Ns.Base {}`],
  ["jsxMapped", `function App(){ return <Button>x</Button> }`, ],
  ["jsxTopLevel", `const x = <div />`],
  ["jsxField", `class C { render(){ return <Comp/> } }`],
  ["jsxLowercaseAndUpper", `function App(){ return <div><Comp/></div> }`],
  ["jsxNamespaced", `function App(){ return <svg:path/> }`],
]
for (const [name, src] of cases) {
  let r
  try { r = await run(src, "probe.tsx") } catch(e:any) { console.log("=== " + name + " THREW", e.message); continue }
  const { res } = r
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
