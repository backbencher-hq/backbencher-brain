import { run } from "./probe"
for (const [n, s] of [
  ["testCallback", `test("x", () => {\n  const local = 1\n  return local\n})`],
  ["forEachCallback", `items.forEach(() => {\n  const inner = 1\n})`],
  ["describeNested", `describe("suite", () => {\n  let value = 1\n  it("works", () => { value = 2 })\n})`],
  ["moduleArrow", `const f = () => {\n  const local = 1\n  return local\n}`],
  ["iife", `;(function(){ const hidden = 1 })()`],
  ["arrowArg", `run(() => { const hidden = 1 })`],
  ["functionExprArg", `run(function() { const hidden = 1 })`],
  ["objMethodLocal", `const o = { m(){ const local = 1 } }`],
  ["classMethodLocal", `class A { m(){ const local = 1 } }`],
  ["callLocal", `function outer(){ const local = 1 }`],
  ["assignArrow", `let f\nf = () => { const local = 1 }`],
  ["exportArrow", `export const f = () => { const local = 1 }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, "SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}${x.ownerName?"@"+x.ownerName:""}`).join(", "))
}
