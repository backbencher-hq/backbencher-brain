// DOES THE `def <T>` MISPARSE FABRICATE EDGES? The node tree is
//   field_declaration "def <T> T"  -> generic_type { type_identifier "def", type_arguments { type_identifier "T" } }
//                                   -> variable_declarator "T"
//   constructor_declaration "f(T x)"
// so the analyzer sees a FIELD whose type is `def<T>` and whose name is `T`. Measured question: how many
// symbols and edges does this shape produce that the CORRECT parse would not?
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
const mod: any = await import(`${ROOT}/src/ast/real-groovy-analyzer.ts`)
const a = new mod.RealGroovyAnalyzer()

// A single-file probe: what does the shape emit?
const SRC = "class A { def <T> T f(T x) { x } }"
const p = new ParserClass(); p.setLanguage(grammar)
{
  const t = p.parse(SRC)
  const res = a.analyze(t.rootNode, SRC, "A.groovy")
  console.log("PROBE on the misparse shape:")
  for (const s of (res.symbols ?? [])) console.log(`   sym ${String(s.kind).padEnd(11)} ${s.name}`)
  for (const r of (res.relationships ?? [])) console.log(`   rel ${String(r.type).padEnd(11)} ${r.source} -> ${r.target}`)
}
// Corpus count of the shape, so the damage is a number.
const files: string[] = []
for (const r of ["grails-core", "geb", "graphql-java"]) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) files.push(`${CORPUS}/${r}/${rel}`)
}
const DEF = /\bdef\s+<([^>]+)>\s+[A-Za-z_$][\w$.<>\[\]]*\s+([A-Za-z_$][\w$]*)\s*\(/g
let decls = 0, filesHit = 0
let fieldNamedA_TP = 0, refFromOwner = 0
for (const f of files) {
  let src = ""; try { src = readFileSync(f, "utf8") } catch { continue }
  const d = [...src.matchAll(DEF)]
  if (d.length === 0) continue
  decls += d.length; filesHit++
  const t = p.parse(src)
  const res = a.analyze(t.rootNode, src, f)
  // A symbol whose name is one of the declared parameter names AND whose nodeType is a field = fabricated
  const tps = new Set<string>()
  for (const m of d) for (const n of String(m[1]).split(",")) { const nm = n.trim().split(/\s+/)[0]; if (nm) tps.add(nm) }
  for (const s of (res.symbols ?? [])) {
    if (tps.has(s.name) && (s.kind === "property" || s.kind === "field" || String(s.metadata?.nodeType ?? "").includes("field"))) fieldNamedA_TP++
  }
  for (const r of (res.relationships ?? [])) {
    if (String(r.type) === "references" && tps.has(String(r.target)) && !String(r.source).includes(".")) refFromOwner++
  }
}
console.log(`\ncorpus: ${decls} def-form generic declarations in ${filesHit} files`)
console.log(`  fabricated FIELD/PROPERTY symbols named after a type parameter : ${fieldNamedA_TP}`)
console.log(`  references edges whose target is a type parameter (any source)  : ${refFromOwner}`)
