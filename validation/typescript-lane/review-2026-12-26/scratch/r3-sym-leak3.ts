import { run } from "./probe"
// Impact: does the leaked callback-local symbol become a target for OTHER functions' references?
const src = `test("x", () => {
  const shared = 1
  return shared
})

function other() {
  const shared = 2
  return shared
}
export function usesShared() {
  return shared
}
`
const { res } = await run(src)
console.log("SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}@${s.ownerName} L${s.range.startLine}`).join(" | "))
console.log("RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target} (L${r.line_number})`).join(" | "))
