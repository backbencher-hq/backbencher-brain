/**
 * core-probe.ts — lane-A review probe: parse a Java snippet with the pinned
 * wasm, print the node types (optionally filtered) and/or the analyzer output.
 *
 * Usage:
 *   bun run validation/java-lane/review-2026-12-26/probes/core-probe.ts <file.java> [--ast] [--json]
 */
import * as fs from "fs"
import * as path from "path"

const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")
const file = process.argv[2]
if (!file) { console.error("usage: core-probe.ts <file.java> [--ast] [--json]"); process.exit(1) }
const wantAst = process.argv.includes("--ast")
const wantJson = process.argv.includes("--json")
const content = fs.readFileSync(file, "utf8")

const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(fs.readFileSync(path.join(ROOT, "wasm", "tree-sitter-java.wasm")))
const parser = new ParserClass()
parser.setLanguage(grammar)
const tree = parser.parse(content)

if (wantAst) {
  const walk = (n: any, d: number): void => {
    const pad = "  ".repeat(d)
    const field = n.parent ? (() => { for (const k of ["name", "type", "object", "left", "right", "field", "body", "value", "element", "declarator"]) { if (n.parent.childForFieldName?.(k)?.id === n.id) return ` ${k}: ` } return " " })() : " "
    const txt = n.childCount === 0 ? ` ${JSON.stringify(n.text)}` : ""
    console.log(`${pad}${n.type}${field}${txt} [${n.startPosition.row + 1}:${n.startPosition.column + 1}]`)
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1)
  }
  walk(tree.rootNode, 0)
}

const { RealJavaAnalyzer } = await import(path.join(ROOT, "src/ast/real-java-analyzer.ts"))
const analyzer: any = new RealJavaAnalyzer()
const result = analyzer.analyze(tree.rootNode, content, file)
if (wantJson) {
  console.log(JSON.stringify(result, null, 2))
} else {
  console.log("--- symbols ---")
  for (const s of result.symbols) console.log(`${s.kind} ${s.name}${s.ownerName ? ` owner=${s.ownerName}` : ""} L${s.range?.startLine}${s.returnType ? ` : ${s.returnType}` : ""}${s.visibility ? ` [${s.visibility}]` : ""}`)
  console.log("--- relationships ---")
  for (const r of result.relationships) {
    const md = r.metadata ?? {}
    const m = Object.fromEntries(Object.entries(md).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : v]))
    console.log(`${r.type} ${r.source} -> ${r.target} c=${r.confidence}${r.line_number ? ` L${r.line_number}` : ""} ${JSON.stringify(m)}`)
  }
}
