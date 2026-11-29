// THE CHEAP FINDING BEFORE THE ARM: of the unresolved bare `calls`, how many have a receiver name whose
// DECLARED TYPE the file actually writes down? An unresolved row whose receiver has no written type can
// never be moved by an owner channel — that is kotlin's DSL finding, and this measures it for groovy.
//
// Not a gate and not a claim: a census. It maps each unresolved call's receiver name against the inert
// receiver-type index the analyzer builds for that same file.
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
  repoFiles[r] = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy' '*.gvy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
}
const admitted: string[] = []
for (const r of Object.keys(repoFiles)) for (const rel of repoFiles[r]) admitted.push(`${CORPUS}/${r}/${rel}`)
admitted.sort((x, y) => x.localeCompare(y))
const slice = admitted.slice(0, LIMIT)

const parse = (abs: string) => {
  const src = readFileSync(abs, "utf8")
  const p = new ParserClass(); p.setLanguage(grammar)
  const t = p.parse(src)
  const res = a.analyze(t.rootNode, src, abs)
  const idx = (a as any).buildReceiverTypeIndex(t.rootNode)
  p.delete?.()
  return { res, idx }
}

let callsTotal = 0, callsResolved = 0, bare = 0, bareUnresolved = 0
let withTypedReceiver = 0, withoutTypedReceiver = 0, noReceiverAtAll = 0
const typedSamples: string[] = []
for (const f of slice) {
  const { res, idx } = parse(f)
  for (const rel of res.relationships ?? []) {
    if (String(rel.type) !== "calls") continue
    callsTotal++
    const tgt = String(rel.target ?? "")
    if (/[.:]/.test(tgt)) continue // dotted = not this census
    bare++
    const expr = String((rel.metadata as any)?.groovyCallExpression ?? "")
    // The receiver is everything before the method name in the qualified call expression.
    const m = /^(.+)\.[^.]+$/.exec(expr)
    if (!m) { noReceiverAtAll++; continue }
    const recv = m[1].trim()
    // Only ONE-segment receivers are claimable (refusal 2: no chains).
    if (/[.[\]()]/.test(recv)) { noReceiverAtAll++; continue }
    if (idx.types.has(recv)) {
      withTypedReceiver++
      if (typedSamples.length < 6) typedSamples.push(`${recv}:${idx.types.get(recv)} -> ${tgt}`)
    } else withoutTypedReceiver++
  }
}
console.log(`slice: ${LIMIT} files of ${admitted.length}`)
console.log(`calls edges: ${callsTotal}  bare: ${bare}`)
console.log(`  receiver has a WRITTEN type in-file  : ${withTypedReceiver}   <- the owner channel CAN reach these`)
console.log(`  receiver has NO written type in-file : ${withoutTypedReceiver}   <- a receiver index cannot move these`)
console.log(`  no single-segment receiver (chain/literal/free call): ${noReceiverAtAll}`)
console.log(`typed samples: ${typedSamples.join(" | ")}`)
