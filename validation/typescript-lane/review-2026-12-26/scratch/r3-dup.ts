import { run } from "./probe"
for (const [n, s] of [
  ["dupCallSameLine", `class A { run(){ helper(); helper() } }\nfunction helper(){}`],
  ["dupRefInTwoMethods", `class A { a(){ helper() } b(){ helper() } }\nfunction helper(){}`],
  ["dupExportNamed", `const x = 1\nexport { x, x as y }`],
  ["dupDecoratorArg", `@Dec("a") @Dec("b")\nclass A {}`],
  ["sameNameTwice", `class A { m(){} }\nclass B { m(){} }`],
  ["extends2", `class A {}\nclass B extends A {}`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  const rels = res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}@L${r.line_number}`)
  const dups = rels.filter((x,i)=>rels.indexOf(x)!==i)
  console.log("=== " + n, "DUPS:", dups.join(" | ") || "(none)", "| ALL:", rels.join(" , "))
}
