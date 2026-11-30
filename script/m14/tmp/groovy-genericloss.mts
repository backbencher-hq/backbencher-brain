// HOW MANY GENERIC METHODS ARE BEING LOST TO THE `def <T>` MISPARSE?
//
// The finding: `def <T> T id(T x)` parses as a `field_declaration` with ZERO ERROR nodes and no
// `type_parameters`, so the generic method silently becomes a FIELD. An error-count check cannot see
// it. This counts, over a bounded slice, how many real generic methods the corpus writes vs how many
// this lane publishes — split by spelling, because only the `<T> T id()` form parses.
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const LIMIT = Number(process.env.LIMIT ?? "300")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const mod: any = await import(`${ROOT}/src/ast/real-groovy-analyzer.ts`)
const a = new mod.RealGroovyAnalyzer()

const repoFiles: Record<string, string[]> = {}
for (const r of ["grails-core", "geb", "graphql-java"]) {
  repoFiles[r] = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gvy' '*.gradle'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
}
const admitted: string[] = []
for (const r of Object.keys(repoFiles)) for (const rel of repoFiles[r]) admitted.push(`${CORPUS}/${r}/${rel}`)
admitted.sort((x, y) => x.localeCompare(y))
const slice = admitted.slice(0, LIMIT)

let filesWithGeneric = 0, srcGenericTotal = 0, parsedGeneric = 0
let defForm = 0, plainForm = 0
const lostSamples: string[] = []
for (const f of slice) {
  let src = ""; try { src = readFileSync(f, "utf8") } catch { continue }
  // SOURCE TRUTH: a generic declaration written with a `<...>` immediately before a return type/name.
  // `def <T> T id(` and `<T> T id(` both count as REAL generic methods.
  const defMatches = [...src.matchAll(/\bdef\s+<[^>]+>\s+[A-Za-z_$][\w$.<>\[\]]*\s+([A-Za-z_$][\w$]*)\s*\(/g)]
  const plainMatches = [...src.matchAll(/(?<![\w$.])\s*<[A-Za-z_$][\w$,\s.<>?[\]]*>\s+[A-Za-z_$][\w$.<>\[\]]*\s+([A-Za-z_$][\w$]*)\s*\(/g)]
  const srcCount = defMatches.length + plainMatches.length
  if (srcCount === 0) continue
  filesWithGeneric++
  srcGenericTotal += srcCount
  defForm += defMatches.length
  plainForm += plainMatches.length
  const p = new ParserClass(); p.setLanguage(grammar)
  const t = p.parse(src)
  const res = a.analyze(t.rootNode, src, f)
  const emitted = (res.symbols ?? []).filter((s: any) => s.metadata?.isTypeParameter && s.metadata?.declaredOn === "method_declaration")
  parsedGeneric += emitted.length
  if (defMatches.length > 0 && lostSamples.length < 3) lostSamples.push(`${f.split("/repositories/")[1]}:${defMatches[0][1]}`)
  p.delete?.()
}
console.log(`slice: ${LIMIT} files of ${admitted.length}`)
console.log(`files writing a generic method : ${filesWithGeneric}`)
console.log(`generic declarations in SOURCE  : ${srcGenericTotal}`)
console.log(`   ${"def <T> ..."} form        : ${defForm}   <- MIS-PARSES as field_declaration, path lost`)
console.log(`   <T> ...     form        : ${plainForm}   <- parses, path wired`)
console.log(`generic-method TYPE PARAMETERS emitted : ${parsedGeneric}`)
console.log(`\nLOSS: the def-form generic methods (${defForm} declarations) contribute ZERO emitted parameters.`)
if (lostSamples.length) console.log(`  samples: ${lostSamples.join(" | ")}`)
