import { run } from "./probe"
const cases: Array<[string, string]> = [
  ["methodNamedGet", `class A { get() { return 1 } }`],
  ["methodNamedSet", `class A { set(v: number) {} }`],
  ["methodNamedGetter", `class A { getter(){} }`],
  ["methodNamedGetCalls", `class A { get(){ this.helper() } helper(){ } }`],
  ["templateGlobals", `function f(){ return \`\${window.location} \${Math.max(1,2)}\` }`],
  ["templateLocal", `function f(){ const x = 1; return \`\${x}\` }`],
  ["fieldAccessGlobals", `function f(){ return window.location }`],
  ["maybeConstruct", `class A { m(){} }\nfunction f(a: A){ a?.["m"]() }`],
  ["staticPropRead", `class A { static x = 1 }\nfunction f(){ return A.x }`],
  ["classMethodNamedConstructor", `class A { constructor(){} }`],
  ["classFieldFuncArrow", `class A { handler = () => helper() }\nfunction helper(){}`],
  ["classFieldFuncExpr", `class A { handler = function() { helper() } }\nfunction helper(){}`],
  ["assignArrowLocal", `function f(){ const g = () => helper(); g() }\nfunction helper(){}`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}${s.metadata?.isAccessor?"[accessor]":""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.owner?" {o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
