import { run } from "./probe"
for (const [n, s] of [
  ["fnBodyObj", `function f() {\n  const Comp = { render() { return 1 } }\n  return Comp\n}`],
  ["moduleObj", `const Comp = { render() { return 1 } }`],
  ["methodBodyObj", `class A { m() {\n  const o = { deep() {} }\n  return o\n} }`],
  ["cbBodyObj", `run(() => {\n  const Comp = { render() { return 1 } }\n  return Comp\n})`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, "SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}${x.ownerName?"@"+x.ownerName:""}`).join(", ") || "(none)", "| RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}
