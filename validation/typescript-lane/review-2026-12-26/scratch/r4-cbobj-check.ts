import { run } from "./probe"
for (const [n, s] of [
  ["cbObj", `it("x", () => { const App = { setup(){ return 1 } } })`],
  ["cbObjNested", `describe("d", () => { it("x", () => { const App = { setup(){} } }) })`],
  ["fnObj", `function f(){ const App = { setup(){ return 1 } } }`],
  ["arrowBound", `const g = () => { const o = { m(){} } }`],
  ["moduleObj", `const App = { setup(){ return 1 } }`],
  ["cbFnExpr", `run(function(){ const o = { m(){} } })`],
  ["cbPlainLocal", `it("x", () => { const hidden = 1; return hidden })`],
  ["cbVarObj", `it("x", () => { var App = { setup(){} } })`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("== " + n, "SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}${x.ownerName?"@"+x.ownerName:""}`).join(","), "| contains:", res.relationships.filter((r:any)=>r.type==="contains").map((r:any)=>`${r.source}->${r.target}`).join(",") || "-")
}
