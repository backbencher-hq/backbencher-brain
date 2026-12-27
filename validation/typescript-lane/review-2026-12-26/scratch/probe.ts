console.error("START")
import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
let _wts: any = null
let _parser: any = null
let _parserTsx: any = null

async function getParser(tsx = false): Promise<any> {
  const wts: any = await import("web-tree-sitter")
  const ParserClass = wts.Parser ?? wts.default ?? wts
  const Language = wts.Language ?? wts.default?.Language
  if (!_wts) {
    await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
    _wts = { P: ParserClass, L: Language }
  }
  const wasm = tsx ? "tree-sitter-tsx.wasm" : "tree-sitter-typescript.wasm"
  const grammar = await _wts.L.load(fs.readFileSync(path.join(ROOT, "wasm", wasm)))
  const parser = new _wts.P()
  parser.setLanguage(grammar)
  return parser
}

export async function run(source: string, filePathOrExt = "probe.ts", context?: any): Promise<any> {
  const tsx = filePathOrExt.endsWith(".tsx")
  const parser = await getParser(tsx)
  const tree = parser.parse(source)
  const mod: any = await import(path.join(ROOT, "src/ast/real-typescript-analyzer.ts").replace(/\.ts$/, ""))
  const analyzer = new mod.RealTypeScriptAnalyzer()
  const res = await analyzer.analyze(tree.rootNode, source, filePathOrExt, context)
  return { tree, res }
}

export function dump(res: any, opts: any = {}) {
  const syms = res.symbols.map((s: any) => ({ name: s.name, kind: s.kind, owner: s.ownerName, scope: s.scope, q: s.qualifiedName, lines: `${s.range?.startLine}-${s.range?.endLine}`, sig: s.signature, dec: s.decorators }))
  const rels = res.relationships.map((r: any) => ({ type: r.type, from: r.source, to: r.target, conf: r.confidence, line: r.line_number, meta: r.metadata }))
  return { syms, rels }
}
