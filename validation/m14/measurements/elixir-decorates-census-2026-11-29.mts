import { readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
const ROOT = "/home/ishaq2321/mcp/backbencher-brain"
const corpus = "/home/ishaq2321/bb_tests/repositories"
const roots = ["elixir", "gql-absinthe", "phoenix", "otp", "rebar3"]
const files: string[] = []
const walk = (d: string) => {
  let ents: string[] = []
  try { ents = readdirSync(d) } catch { return }
  for (const e of ents) {
    if (e === ".git" || e === "_build" || e === "deps" || e === "node_modules") continue
    const p = path.join(d, e)
    let st
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p)
    else if (p.endsWith(".ex") || p.endsWith(".exs")) files.push(p)
  }
}
for (const r of roots) walk(path.join(corpus, r))
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-elixir.wasm")))
const parser = new ParserClass()
parser.setLanguage(grammar)

// E10 CENSUS: attributes that sit DIRECTLY above a declaration (java's decorator shape).
// Question: does any of them NAME an entity the file (or the corpus) declares?
let attrs = 0
const aboveDef = new Map<string, number>()
const valueShapes = new Map<string, number>()
for (const f of files) {
  const src = readFileSync(f, "utf8")
  if (!src.includes("@")) continue
  const tree = parser.parse(src)
  const lines = src.split("\n")
  const visit = (n: any) => {
    if (n.type === "unary_operator" && n.text.startsWith("@")) {
      attrs++
      const name = (n.text.match(/^@[\w!?]+/) ?? [""])[0]
      const row = n.startPosition.row
      const next = (lines[row + 1] ?? "").trim()
      if (/^(def|defp|defmacro|defmodule|defstruct|defimpl|defdelegate|defguard)/.test(next)) {
        aboveDef.set(name, (aboveDef.get(name) ?? 0) + 1)
        const val = n.text.slice(name.length).trim()
        const shape = val === "" ? "none" : /^(true|false|nil)$/.test(val) ? "boolean" : /^"/.test(val) ? "string" : /^\[/.test(val) ? "list" : /^%/.test(val) ? "struct" : /^\{/.test(val) ? "tuple" : /^[A-Z]/.test(val) ? "alias" : /^\d/.test(val) ? "number" : "expr"
        valueShapes.set(shape, (valueShapes.get(shape) ?? 0) + 1)
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) visit(n.namedChild(i))
  }
  visit(tree.rootNode)
}
const top = [...aboveDef].sort((a, b) => b[1] - a[1]).slice(0, 15)
console.log("files", files.length, "attributes", attrs)
console.log("ATTRIBUTES DIRECTLY ABOVE A DECLARATION:", [...aboveDef.values()].reduce((a, b) => a + b, 0))
console.log("top:", top.map(([k, v]) => `${k}:${v}`).join(" "))
console.log("value shapes:", [...valueShapes].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(" "))
