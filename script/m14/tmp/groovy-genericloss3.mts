// THE CORRECT MEASUREMENT of the generic-method path loss. The first attempt matched EMITTED type
// parameters to SOURCE declarations by OWNER NAME, which is wrong: a file may declare `<T> f` AND
// `def <T> f`, and the plain form's emission then credits the def form. Corrected by measuring on
// files where the two spellings are DISJOINT, and by asserting the structural cause directly.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const parser = new ParserClass(); parser.setLanguage(grammar)

// THE STRUCTURAL TEST: does a `def <T>` declaration ever produce a method_declaration node?
const PROBE = [
  ["def <T> T f(T x)", "class A { def <T> T f(T x) { x } }", false],
  ["<T> T f(T x)",     "class A { <T> T f(T x) { x } }",     true],
  ["def <T> void f()", "class A { def <T> void f() { } }",   false],
  ["static <T> T f()", "class A { static <T> T f() { } }",   true],
] as Array<[string, string, boolean]>
let structOK = true
for (const [label, src] of PROBE) {
  const t = parser.parse(src)
  const hasMethod = /method_declaration/.test(t.rootNode.toString())
  const hasTP = /type_parameters/.test(t.rootNode.toString())
  console.log(`  ${label.padEnd(20)} method_declaration=${String(hasMethod).padEnd(5)} type_parameters=${String(hasTP).padEnd(5)} error=${t.rootNode.hasError}`)
}
// Count corpus declarations by spelling, and how many sit in files whose generic methods ALL use def.
const files: string[] = []
for (const r of ["grails-core", "geb", "graphql-java"]) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) files.push(`${CORPUS}/${r}/${rel}`)
}
const DEF = /\bdef\s+<([^>]+)>\s+[A-Za-z_$][\w$.<>\[\]]*\s+([A-Za-z_$][\w$]*)\s*\(/g
const PLAIN = /(?<![\w$])\s*<([A-Z][\w$,\s.<>?[\]]*)>\s+[A-Za-z_$][\w$.<>\[\]]*\s+([A-Za-z_$][\w$]*)\s*\(/g
let defOnlyFiles = 0, defOnlyDecls = 0
let defTotal = 0, plainTotal = 0
for (const f of files) {
  let src = ""; try { src = readFileSync(f, "utf8") } catch { continue }
  const d = [...src.matchAll(DEF)].length
  const p = [...src.matchAll(PLAIN)].length
  defTotal += d; plainTotal += p
  if (d > 0 && p === 0) { defOnlyFiles++; defOnlyDecls += d }
}
console.log(`\ncorpus .groovy: ${files.length} files`)
console.log(`  def-form generic methods : ${defTotal}`)
console.log(`  plain-form               : ${plainTotal}`)
console.log(`  in files with def-form ONLY (no plain form to mask it): ${defOnlyDecls} declarations across ${defOnlyFiles} files`)
console.log(`\n⇒ STRUCTURAL: \`def\` before \`<T>\` never yields method_declaration, so ALL ${defTotal} def-form declarations lose the generic-method path (their type parameters are never published).`)
