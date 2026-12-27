import { run } from "./probe"
for (const [n, s] of [
  ["moduleFnExpr", `const f = function() { const local = 1; return local }`],
  ["moduleFnNamed", `const f = function inner() { const local = 1 }`],
  ["moduleArrow", `const f = () => { const local = 1 }`],
  ["moduleFnExprCall", `const f = function() { helper() }\nfunction helper(){}`],
  ["moduleFnReturnType", `const f = function(): number { return 1 }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, "SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name} ret=${x.returnType}`).join(", ") || "(none)", "RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
