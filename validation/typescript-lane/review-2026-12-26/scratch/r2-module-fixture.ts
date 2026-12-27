import { run } from "./probe"
for (const [name, src] of [
  ["moduleUse", `function f(){}\nconst x = f`],
  ["moduleEnum", `enum E { A }\nconst e = E.A`],
  ["moduleObj", `const props = { a: 1 }\nconst b = props.a`],
  ["moduleCall", `function h(){}\nh()`],
  ["moduleNew", `class A {}\nconst a = new A()`],
  ["fnUse", `function f(){ return helper() }\nfunction helper(){}`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log(name, "->", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.fileLevel?"[FL]":""}`).join(" | "))
}
