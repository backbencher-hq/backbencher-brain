import { run } from "./probe"
for (const [n, s] of [
  ["staticBlock", `class A { static { const y = helper() } }\nfunction helper(){}`],
  ["staticBlockStatic", `class A { static x = 1; static { init() } static init(){} }`],
  ["propInitializer", `class A { svc = new Svc().make() }\nclass Svc { make(){} }`],
  ["propArrowCall", `class A { handler = () => helper() }\nfunction helper(){}`],
  ["classMethodFnExpr", `class A { m = function(){ helper() } }\nfunction helper(){}`],
  ["getterArrowBody", `class A { get f(){ return () => helper() } }\nfunction helper(){}`],
  ["exportDefaultClassCall", `export default class { m(){ helper() } }\nfunction helper(){}`],
  ["abstractCall", `abstract class A { run(){ helper() } }\nfunction helper(){}`],
  ["innerFnInMethod", `class A { m(){ return function(){ helper() } } }\nfunction helper(){}`],
  ["tryInCtor", `class A { constructor(){ try { init() } catch(e){} } init(){} }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, res.relationships.filter((r:any)=>r.type==="calls"||r.type==="references").map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
