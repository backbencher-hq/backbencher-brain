import { run } from "./probe"
for (const [name, src] of [
  ["ifaceMemberType", `interface B { y: number }\ninterface A { x: B }`],
  ["ifaceExtends", `interface B { y: number }\ninterface A extends B {}`],
  ["typeAliasRHS", `interface B { y: number }\ntype T = B`],
  ["arrayDestructure", `const arr = [1]\nconst [a, b] = arr`],
  ["objectDestructure", `const obj = { a: 1 }\nconst { a } = obj`],
  ["paramDefault", `const dflt = 1\nfunction f(x = dflt) {}`],
  ["importTypeUse", `import { Foo } from "./foo"\nconst x: Foo = null as any`],
  ["classFieldType", `interface B { y: number }\nclass A { x: B = null as any }`],
  ["classMethodParam", `interface B { y: number }\nclass A { m(x: B) {} }`],
  ["topLevelAsConst", `const arr = [1] as const`],
  ["topLevelTernary", `const a = true ? 1 : 2`],
  ["topLevelTemplate", `const s = \`\${someVar}\``],
  ["moduleSatisfies", `interface C { m(): void }\nconst o = {} satisfies C`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log("=== " + name)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.relationshipType ?? "", (r.metadata as any)?.isTypeReference ? "[TR]" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "")
}
