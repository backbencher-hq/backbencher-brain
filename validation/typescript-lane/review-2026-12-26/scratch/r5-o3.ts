import { run } from "./probe"
for (const [n, s] of [
  ["cbCast", `test("x", () => {\n  const text = get() as TextNode\n  return text\n})`],
  ["fnCast", `function f(){\n  const text = get() as TextNode\n  return text\n}`],
  ["moduleCast", `const text = get() as TextNode`],
  ["cbCastDirect", `test("x", () => { return get() as TextNode })`],
  ["fnCastDirect", `function f(){ return get() as TextNode }`],
  ["moduleCastDirect", `const x = get() as TextNode`],
] as Array<[string,string]>) {
  const { res } = await run(s, "t.ts")
  console.log("=== " + n)
  for (const r of res.relationships.filter((x:any)=>["references","uses"].includes(x.type))) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
