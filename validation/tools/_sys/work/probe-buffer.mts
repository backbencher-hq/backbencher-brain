// Engine loads grammars from a Uint8Array (engine.ts:1385,1429); my flat probe
// loaded from a PATH. That is the one structural difference. Test both.
import { readFileSync, existsSync } from "node:fs"
const WebTreeSitter: any = await import("web-tree-sitter")
const { Parser, Language } = WebTreeSitter
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
await Parser.init()
const names = ["tree-sitter-typescript.wasm","tree-sitter-python.wasm","tree-sitter-go.wasm",
 "tree-sitter-rust.wasm","tree-sitter-c.wasm","tree-sitter-cpp.wasm","tree-sitter-java.wasm",
 "tree-sitter-ruby.wasm","tree-sitter-lua.wasm","tree-sitter-json.wasm"]
const mode = process.argv[2]
console.log(`start mode=${mode} rss=${rss()}MB`)
const cache: any[] = []
for (let pass = 1; pass <= 3; pass++) {
  for (const n of names) {
    const p = `wasm/${n}`; if (!existsSync(p)) continue
    try {
      const buf = mode === "buffer" ? new Uint8Array(readFileSync(p)) : undefined
      const lang = buf ? await Language.load(buf) : await Language.load(p)
      cache.push(lang)               // engine CACHES the grammar; so do we
      const parser = new Parser(); parser.setLanguage(lang); parser.parse("x=1"); parser.delete()
    } catch (e: any) { console.log("err", n, e?.message) }
  }
  console.log(`mode=${mode} pass ${pass} rss=${rss()}MB`)
}
console.log("DONE " + mode)
