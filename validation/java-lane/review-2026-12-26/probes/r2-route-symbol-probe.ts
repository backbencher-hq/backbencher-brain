import { readFileSync } from "node:fs"
import { RealJavaAnalyzer } from "../../../../src/ast/real-java-analyzer"
import { deriveSpringRoutesInText } from "../../../../src/ast/cross-language-bridges"
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => process.cwd() + "/node_modules/web-tree-sitter/tree-sitter.wasm" })
const grammar = await Language.load(readFileSync(process.cwd() + "/wasm/tree-sitter-java.wasm"))
const parser = new ParserClass(); parser.setLanguage(grammar)
const src = `package com.acme;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
@RestController
@RequestMapping("/api")
public class C {
  @GetMapping("/users/{id}")
  public String get(String id) { return id; }
  @GetMapping("health")
  public String health() { return "ok"; }
  @GetMapping
  public String bare() { return "x"; }
  @RequestMapping(value = "/old", method = org.springframework.web.bind.annotation.RequestMethod.POST)
  public String old() { return "x"; }
}
`
const tree = parser.parse(src)
const r: any = new RealJavaAnalyzer().analyze(tree.rootNode, src, "C.java")
console.log("symbols:", JSON.stringify(r.symbols.filter((s: any) => s.kind === "method").map((s: any) => ({ name: s.name, api: s.apiContractPath, m: s.method ?? null })), null, 0))
console.log("exports:", JSON.stringify(r.relationships.filter((x: any) => x.type === "exports").map((x: any) => ({ t: x.target, md: x.metadata }))))
console.log("spring derived:", JSON.stringify(deriveSpringRoutesInText(src)))
