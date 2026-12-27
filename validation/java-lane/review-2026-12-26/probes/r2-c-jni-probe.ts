import { readFileSync } from "node:fs"
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => process.cwd() + "/node_modules/web-tree-sitter/tree-sitter.wasm" })
const grammar = await Language.load(readFileSync(process.cwd() + "/wasm/tree-sitter-c.wasm"))
const parser = new ParserClass(); parser.setLanguage(grammar)
const src = `#include <jni.h>\nJNIEXPORT jint JNICALL Java_com_acme_NativeBridge_compute(JNIEnv *env, jclass c, jint x) { return x; }\n`
const tree = parser.parse(src)
for (const mod of ["real-c-analyzer", "real-cpp-analyzer"]) {
  try {
    const m: any = await import("../../../../src/ast/" + mod)
    const cls = m.RealCAnalyzer ?? m.RealCppAnalyzer ?? m.default
    const r: any = new cls().analyze(tree.rootNode, src, "acme.c")
    console.log(mod, JSON.stringify(r.symbols.map((s: any) => ({ name: s.name, kind: s.kind, q: s.qualifiedName }))))
  } catch (e: any) { console.log(mod, "ERR", e.message.slice(0, 120)) }
}
