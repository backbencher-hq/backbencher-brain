import { readFileSync } from "node:fs"
import { RealJavaAnalyzer } from "../../../../src/ast/real-java-analyzer"
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => process.cwd() + "/node_modules/web-tree-sitter/tree-sitter.wasm" })
const grammar = await Language.load(readFileSync(process.cwd() + "/wasm/tree-sitter-java.wasm"))
const parser = new ParserClass(); parser.setLanguage(grammar)
const src = `package com.acme;
public class NativeBridge {
  static { System.loadLibrary("acme"); }
  public static native int compute(int x);
  static class Inner { native void go(); }
}
`
const tree = parser.parse(src)
const r: any = new RealJavaAnalyzer().analyze(tree.rootNode, src, "NativeBridge.java")
for (const s of r.symbols) console.log(JSON.stringify({ name: s.name, kind: s.kind, q: s.qualifiedName, owner: s.ownerName, m: s.metadata?.nodeType }))
