import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const wts: any = await import("web-tree-sitter")
await (wts.Parser ?? wts.default ?? wts).init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const p = new ParserClass(); p.setLanguage(grammar)
const files = ["geb/buildSrc/src/main/groovy/geb.published-groovy-module.gradle",
               "geb/doc/manual-snippets/src/test/groovy/modules/BaseAndContextSpec.groovy",
               "grails-core/build-logic/plugins/src/main/groovy/org/apache/grails/buildsrc/GrailsDependencyValidatorPlugin.groovy"]
for (const rel of files) {
  const f = `${CORPUS}/${rel}`
  const src = readFileSync(f, "utf8")
  const t = p.parse(src)
  const bad: any[] = []
  const walk = (n: any) => { if (n.type === "ERROR" || n.isMissing) bad.push({ type: n.type, text: String(n.text).slice(0, 60), line: n.startPosition.row }) ; for (let i=0;i<n.namedChildCount;i++) walk(n.namedChild(i)) }
  walk(t.rootNode)
  console.log(`\n${rel}  (errors=${bad.length})`)
  for (const b of bad.slice(0, 4)) console.log(`   ${b.type} @line ${b.line}: ${JSON.stringify(b.text)}`)
}
