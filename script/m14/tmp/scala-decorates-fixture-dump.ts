/** Dump the decorates fixture output so its pins are written from a run. */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const f = resolve(ROOT, "validation/m14/fixtures/scala/decorates.scala")
const r = await ASTEngine.parseFile(f, readFileSync(f, "utf8"))
console.log("symbols:", r.symbols.map((s: any) => `${s.name}:${s.kind}`).join(" "))
console.log("decorators payload:", r.symbols.filter((s: any) => s.decorators?.length).map((s: any) => `${s.name}=[${s.decorators}]`).join(" "))
console.log("--- decorates edges ---")
for (const x of r.relationships.filter((x: any) => x.type === "decorates")) {
  console.log(`  ${x.source} -> ${x.target} line=${x.line_number} conf=${x.confidence}`)
}
