/** Dump BOTH star fixtures' actual output so the pins are written from a run. */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
for (const name of ["star-placeholder-screened", "star-placeholder-declared"]) {
  const f = resolve(ROOT, `validation/m14/fixtures/scala/${name}.scala`)
  const r = await ASTEngine.parseFile(f, readFileSync(f, "utf8"))
  console.log(`\n=== ${name} ===`)
  console.log("symbols:", r.symbols.map((s: any) => `${s.name}:${s.kind}`).join(" "))
  for (const x of r.relationships.filter((x: any) => x.type === "references")) {
    console.log(`  ${x.source} -> ${x.target} line=${x.line_number} mt=${x.metadata?.relationshipType ?? "-"}`)
  }
  console.log("  star-targeted rows:", r.relationships.filter((x: any) => x.target === "*").length)
}
