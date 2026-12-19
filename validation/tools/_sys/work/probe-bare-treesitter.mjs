// NO bb code at all: web-tree-sitter Language.load repeatedly under plain Node.
// Distinguishes "our parser cache policy leaks" from "web-tree-sitter + this
// runtime cannot free a loaded Language".
import { Language, Parser } from "web-tree-sitter"
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
await Parser.init()
const grammars = ["tree-sitter-typescript.wasm","tree-sitter-python.wasm","tree-sitter-go.wasm",
  "tree-sitter-rust.wasm","tree-sitter-c.wasm","tree-sitter-cpp.wasm","tree-sitter-java.wasm",
  "tree-sitter-ruby.wasm","tree-sitter-lua.wasm","tree-sitter-json.wasm"]
const exists = (await import("node:fs")).existsSync
const avail = grammars.filter(g => exists(`wasm/${g}`))
console.log(`start rss=${rss()}MB, grammars available=${avail.length}`)
for (let pass = 1; pass <= 4; pass++) {
  for (const g of avail) {
    try {
      const lang = await Language.load(`wasm/${g}`)
      const p = new Parser(); p.setLanguage(lang); p.delete()
    } catch {}
  }
  console.log(`bare pass ${pass} rss=${rss()}MB`)
}
console.log("DONE bare")
