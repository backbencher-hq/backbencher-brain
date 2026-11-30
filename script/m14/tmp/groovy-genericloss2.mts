// THE GENERIC-METHOD PATH LOSS, MEASURED CORPUS-WIDE.
// Two spellings exist in the corpus:
//   `def <T> T f(...)`  -> MIS-PARSES as field_declaration (0 ERROR nodes), path LOST
//   `<T> T f(...)`      -> parses as method_declaration, path WIRED
// This counts both in SOURCE and both in EMITTED, so the loss is a number rather than a claim.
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

const files: string[] = []
for (const r of ["grails-core", "geb", "graphql-java"]) {
  const list = execSync(`git -C ${JSON.stringify(`${CORPUS}/${r}`)} ls-files '*.groovy'`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean)
  for (const rel of list) files.push(`${CORPUS}/${r}/${rel}`)
}
let defForm = 0, plainForm = 0, filesDef = 0, filesPlain = 0
let emittedFromDefForm = 0, emittedFromPlainForm = 0
const DEF_RE = /\bdef\s+<([^>]+)>\s+[A-Za-z_$][\w$.<>\[\]]*\s+([A-Za-z_$][\w$]*)\s*\(/g
const PLAIN_RE = /(?<![\w$])\s*<([A-Z][\w$,\s.<>?[\]]*)>\s+[A-Za-z_$][\w$.<>\[\]]*\s+([A-Za-z_$][\w$]*)\s*\(/g
for (const f of files) {
  let src = ""; try { src = readFileSync(f, "utf8") } catch { continue }
  const dm = [...src.matchAll(DEF_RE)], pm = [...src.matchAll(PLAIN_RE)]
  if (dm.length === 0 && pm.length === 0) continue
  const p = new ParserClass(); p.setLanguage(grammar)
  const t = p.parse(src)
  const res = a.analyze(t.rootNode, src, f)
  const byOwner = new Map<string, number>()
  for (const s of (res.symbols ?? [])) if (s.metadata?.isTypeParameter && s.metadata?.declaredOn === "method_declaration") byOwner.set(s.ownerName, (byOwner.get(s.ownerName) ?? 0) + 1)
  defForm += dm.length; plainForm += pm.length
  if (dm.length) filesDef++
  if (pm.length) filesPlain++
  for (const m of dm) if (byOwner.get(m[2])) emittedFromDefForm++
  for (const m of pm) if (byOwner.get(m[2])) emittedFromPlainForm++
  p.delete?.()
}
console.log(`corpus .groovy files scanned: ${files.length}`)
console.log(`generic METHOD declarations in SOURCE:`)
console.log(`  def <T> T f(...)   : ${defForm}  in ${filesDef} files   -> EMITTED params from these: ${emittedFromDefForm}  (LOST ${defForm - emittedFromDefForm})`)
console.log(`  <T> T f(...)       : ${plainForm}  in ${filesPlain} files  -> EMITTED params from these: ${emittedFromPlainForm}  (LOST ${plainForm - emittedFromPlainForm})`)
console.log(`\nTOTAL LOST generic-method declarations: ${defForm - emittedFromDefForm + plainForm - emittedFromPlainForm} of ${defForm + plainForm}`)
