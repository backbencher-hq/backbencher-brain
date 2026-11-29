/** Dump the type-parameter fixture's actual output, so its pins are written from a run. */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const f = resolve(ROOT, "validation/m14/fixtures/scala/type-parameter-symbols.scala")
const r = await ASTEngine.parseFile(f, readFileSync(f, "utf8"))
console.log("--- type parameter SYMBOLS ---")
for (const s of r.symbols) {
  if (!s.metadata?.isTypeParameter) continue
  console.log(`  ${s.name} kind=${s.kind} owner=${s.ownerName} line=${s.range?.startLine} id=${s.id} bound=${JSON.stringify(s.metadata.bound)} variance=${s.metadata.variance}`)
}
const names = new Set(r.symbols.filter((s: any) => s.metadata?.isTypeParameter).map((s: any) => s.name))
console.log("--- references naming a type parameter ---")
for (const x of r.relationships.filter((x: any) => x.type === "references" && names.has(x.target))) {
  console.log(`  ${x.source} -> ${x.target} line=${x.line_number}`)
}
console.log("--- all symbols ---")
console.log("  " + r.symbols.map((s: any) => `${s.name}:${s.kind}`).join(" "))
console.log("--- contains rows for type params ---")
for (const x of r.relationships.filter((x: any) => x.type === "contains" && names.has(x.target))) {
  console.log(`  ${x.source} -> ${x.target} line=${x.line_number}`)
}
