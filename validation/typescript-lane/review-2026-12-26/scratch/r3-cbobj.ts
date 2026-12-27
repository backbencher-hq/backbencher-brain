import { run } from "./probe"
for (const [n, s] of [
  ["cbObj", `test("x", () => {\n  const Comp = { render() { return 1 } }\n  return Comp\n})`],
  ["cbObjMethod", `test("x", () => {\n  const Comp = { setup() { return 1 } }\n  return Comp\n})`],
  ["cbClass", `test("x", () => {\n  class Local { m(){} }\n  return new Local()\n})`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, "SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}${x.ownerName?"@"+x.ownerName:""}`).join(", ") || "(none)", "| RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
