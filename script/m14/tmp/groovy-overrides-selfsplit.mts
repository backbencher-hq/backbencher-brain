// THE SELF-RESOLUTION SPLIT FOR `overrides`, MEASURED ON A SLICE.
//
// The lead's question: of the `overrides` rows the gate reads RESOLVED, how many bind the DECLARING
// ANCESTOR and how many bind the OVERRIDING METHOD ITSELF?
//
// It is computable from the analyzer's own payload plus the project's symbol table, because the edge
// target is the bare member LEAF and the gate's rule for a bare name is: it binds the ONE declaration
// in the project carrying that name (name count === 1). So for each resolved row the binding is
// determined: find the unique declaration of the leaf in the project, and ask whether its OWNER is
// the edge's source owner (self-bound) or a different type (ancestor).
//
// This is a RATIO measured on a slice and applied to the population — stated as such.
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
const analyzer = new mod.RealGroovyAnalyzer()

// Per-project symbol table over the SAME slice (the gate's own scope).
const repoFiles: Record<string, string[]> = {}
for (const r of ["grails-core", "geb", "graphql-java"]) {
  repoFiles[r] = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gradle' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
}
// A CONTIGUOUS slice of the gate's sorted admitted list, matching its ordering.
const admitted: Array<{ repo: string; rel: string; abs: string }> = []
for (const r of Object.keys(repoFiles).sort()) for (const rel of repoFiles[r]) admitted.push({ repo: r, rel, abs: `${CORPUS}/${r}/${rel}` })
admitted.sort((a, b) => a.abs.localeCompare(b.abs))
const OFF = Number(process.env.OFF ?? "0")
const slice = admitted.slice(OFF, OFF + LIMIT)

const perRepo: Record<string, Map<string, Array<{ owner: string; name: string }>>> = {}
const parse = (abs: string): any => {
  const src = readFileSync(abs, "utf8")
  const parser = new ParserClass(); parser.setLanguage(grammar)
  const tree = parser.parse(src)
  const res = analyzer.analyze(tree.rootNode, src, abs)
  parser.delete?.()
  return res
}
// Build the project's name table over the slice.
for (const f of slice) {
  if (!perRepo[f.repo]) perRepo[f.repo] = new Map()
  const idx = perRepo[f.repo]
  const res = parse(f.abs)
  for (const s of res.symbols ?? []) {
    if (!s.name) continue
    const arr = idx.get(s.name) ?? []
    arr.push({ owner: String(s.ownerName ?? ""), name: s.name })
    idx.set(s.name, arr)
  }
}
// Now classify every overrides edge whose leaf is UNIQUELY declared in its project (i.e. RESOLVES).
let resolved = 0, selfBound = 0, ancestor = 0, unresolvable = 0
const samples: string[] = []
for (const f of slice) {
  const idx = perRepo[f.repo]
  const res = parse(f.abs)
  for (const rel of res.relationships ?? []) {
    if (String(rel.type) !== "overrides") continue
    const leaf = String(rel.target)
    const decls = idx.get(leaf) ?? []
    if (decls.length !== 1) { unresolvable++; continue }   // gate would report ambiguous/unresolved
    resolved++
    const srcOwner = String(rel.source).includes(".") ? String(rel.source).split(".")[0] : ""
    const boundOwner = decls[0].owner
    if (boundOwner && boundOwner === srcOwner) {
      selfBound++
      if (samples.length < 5) samples.push(`SELF     ${rel.source} -> ${leaf}   binds ${boundOwner}.${leaf}`)
    } else {
      ancestor++
      if (samples.length < 5) samples.push(`ANCESTOR ${rel.source} -> ${leaf}   binds ${boundOwner}.${leaf}`)
    }
  }
}
console.log(`slice: files [${OFF}, ${OFF+slice.length}) of ${admitted.length} of the gate's sorted admitted list`)
console.log(`overrides rows whose leaf is UNIQUELY declared in its project (= gate RESOLVED): ${resolved}`)
console.log(`  SELF-BOUND   (binds the overriding method itself): ${selfBound}  (${(selfBound / resolved * 100).toFixed(1)}%)`)
console.log(`  ANCESTOR     (binds a different declaring type)  : ${ancestor}  (${(ancestor / resolved * 100).toFixed(1)}%)`)
console.log(`  rows the gate would NOT resolve (ambiguous/none)  : ${unresolvable}`)
console.log(`samples:`)
for (const s of samples) console.log("  " + s)
