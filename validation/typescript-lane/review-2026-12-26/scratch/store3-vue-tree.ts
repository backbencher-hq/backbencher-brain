import * as fs from "fs"
import * as path from "path"
import { createRequire } from "node:module"
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
const L = wts.Language ?? wts
await P.init({ locateFile: () => path.join(process.cwd(), "node_modules/web-tree-sitter/tree-sitter.wasm") })
const lang = await L.load(fs.readFileSync(path.join(process.cwd(), "wasm/tree-sitter-vue.wasm")))
const parser = new P(); parser.setLanguage(lang)
const src = fs.readFileSync("validation/typescript-lane/review-2026-12-26/round-3/fixtures/vue-sfc/src/Step.vue", "utf8")
const tree = parser.parse(src)
function walk(n: any, d = 0) {
  if (n.type === "script_element" || n.type === "start_tag" || n.type === "attribute" || n.type === "raw_text") {
    console.log("  ".repeat(d) + n.type, JSON.stringify(n.text.slice(0, 80)))
  }
  for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) walk(c, d + 1) }
}
walk(tree.rootNode)
