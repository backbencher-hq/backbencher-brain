import { run } from "./probe"
const cases: Array<[string, string, string?]> = [
  ["templateLocal", `const style = computed(() => {
  const varPrefix = \`--\${namespace.value}-dialog\` as const
  return { top: \`\${varPrefix}-margin-top\` }
})
const namespace = { value: "el" }`],
  ["interfaceKeyProp", `type TreeOptionProps = { key: TreeKey }\nconst key = 1`],
  ["interfacePropSameName", `interface AnchorContext { href: string }\nconst href = 1`],
  ["templateInMethod", `class A { m(){ const p = 1; return \`\${p}\` } }`],
  ["templateInArrowLocal", `const f = () => { const p = 1; return \`\${p}\` }`],
  ["templateNestedArrow", `const f = () => { const g = () => { const p = 1; return \`\${p}\` } }`],
]
for (const [name, src] of cases) {
  const { res } = await run(src)
  console.log("=== " + name)
  console.log("  SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${JSON.stringify(r.source)}->${JSON.stringify(r.target)}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.isTemplateInterpolation?"[TEMPLATE]":""}`).join("\n        "))
}
