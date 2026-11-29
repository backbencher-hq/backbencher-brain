// OF THE `decorates` TARGETS, HOW MANY ARE DECLARED **ANYWHERE IN THE CORPUS**?
// These are the two halves of the claim: a target declared in the project can never be external, and a
// target declared nowhere is exactly what a namespace claim asserts. Counted, not assumed.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPOS = ["grails-core", "geb", "graphql-java"]
// Every annotation type DECLARED in the corpus (Groovy: @interface or annotation_type_declaration)
const declared = new Set<string>()
for (const r of REPOS) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gradle' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) {
    let src = ""
    try { src = readFileSync(`${CORPUS}/${r}/${rel}`, "utf8") } catch { continue }
    // Groovy annotation declaration: `@interface Foo` / `@interface Foo {`
    for (const m of src.matchAll(/@interface\s+([A-Za-z_][A-Za-z0-9_]*)/g)) declared.add(m[1])
  }
}
console.log(`annotation types DECLARED in the corpus: ${declared.size}`)
console.log([...declared].sort().slice(0, 60).join(", "))
