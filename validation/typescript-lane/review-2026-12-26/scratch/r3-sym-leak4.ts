import { run } from "./probe"
for (const [n, s] of [
  ["classFieldArrow", `class A { handler = () => { const local = 1; return local } }`],
  ["classFieldFnExpr", `class A { handler = function() { const local = 1 } }`],
  ["classStaticBlock", `class A { static { const local = 1 } }`],
  ["moduleFnExprCall", `run(function(){ const hidden = 1 })`],
  ["iifeArrow", `;(() => { const hidden = 1 })()`],
  ["arrowInArrowModule", `const outer = () => { const inner = () => { const deep = 1 }; return inner }`],
  ["methodArrowLocal", `class A { m(){ const cb = () => { const local = 1 }; return cb } }`],
  ["fnArrowLocal", `function f(){ const cb = () => { const local = 1 }; return cb }`],
  ["forLoopArrow", `for (const x of items) { const y = 1 }`],
  ["moduleIfBlock", `if (cond) { const local = 1 }`],
  ["topLevelTry", `try { const local = 1 } catch (e) { const other = 2 }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, "SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}`).join(", ") || "(none)")
}
