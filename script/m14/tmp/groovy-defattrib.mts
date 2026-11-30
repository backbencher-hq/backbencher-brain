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
// The "46 emitted from def-form" was counted by OWNER NAME match — but a file can have BOTH a plain
// `<T> f` and a `def <T> f` with the SAME name, so the match credited the def form with the plain
// form's emission. Measure a file that has ONLY def form and confirm zero emission.
const files = ["/home/ishaq2321/bb_tests/repositories/geb/module/geb-core/src/main/groovy/geb/waiting/UninitializedWaitingSupport.groovy",
               "/home/ishaq2321/bb_tests/repositories/grails-core/grails-test-core/src/main/groovy/org/grails/plugins/testing/GrailsMockHttpServletRequest.groovy"]
for (const f of files) {
  const src = readFileSync(f, "utf8")
  const defs = [...src.matchAll(/\bdef\s+<([^>]+)>\s+[A-Za-z_$][\w$.<>\[\]]*\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[2])
  const plains = [...src.matchAll(/(?<![\w$])\s*<([A-Z][\w$,\s.<>?[\]]*)>\s+[A-Za-z_$][\w$.<>\[\]]*\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[2])
  const p = new ParserClass(); p.setLanguage(grammar)
  const t = p.parse(src)
  const res = a.analyze(t.rootNode, src, f)
  const emitted = (res.symbols ?? []).filter((s: any) => s.metadata?.isTypeParameter && s.metadata?.declaredOn === "method_declaration").map((s: any) => s.ownerName)
  console.log(`\n${f.split("/repositories/")[1]}`)
  console.log(`  def-form names : ${defs.join(",") || "-"}`)
  console.log(`  plain-form names: ${plains.join(",") || "-"}`)
  console.log(`  EMITTED owners  : ${emitted.join(",") || "(none)"}`)
  console.log(`  intersect(def, emitted): ${defs.filter(d => emitted.includes(d)).join(",") || "(none)"}`)
  p.delete?.()
}
