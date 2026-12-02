/** Dump the exact value-node texts the animation walk visits, so a keyword filter is measured. */
import { writeFileSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"

const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts.default
const L = wts.Language ?? wts.default?.Language
await P.init({ locateFile: () => path.join(process.cwd(), "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const parser = new P()
parser.setLanguage(await L.load(readFileSync(path.join(process.cwd(), "wasm", "tree-sitter-css.wasm"))))

const src = [
  `@keyframes spin { from { opacity: 0 } to { opacity: 1 } }`,
  `.a { animation: spin 2s ease-in infinite; }`,
  `.b { animation: ghost 1.5s linear 200ms alternate both; }`,
  `.c { animation-name: ghost2; }`,
  `.d { animation: 3s steps(4, end) fadein cubic-bezier(0.1, 0.2, 0.3, 1); }`,
].join("\n")
const tree = parser.parse(src)
const walk = (n: any, depth = 0): void => {
  if (n.type === "declaration" && /animation/.test(n.text)) {
    console.log(`DECL: ${n.text.replace(/\n/g, " ")}`)
    const visit = (c: any, d: number): void => {
      if (["plain_value", "identifier", "string_value", "call_expression", "integer_value", "float_value", "unit", "function_name"].includes(c.type)) {
        console.log(`   ${" ".repeat(d)}${c.type.padEnd(16)} ${JSON.stringify(c.text)}`)
      }
      for (let i = 0; i < c.childCount; i++) { const k = c.child(i); if (k && k.isNamed) visit(k, d + 1) }
    }
    for (let i = 0; i < n.childCount; i++) { const c = n.child(i); if (c && c.isNamed) visit(c, 1) }
    console.log()
    return
  }
  for (let i = 0; i < n.childCount; i++) { const c = n.child(i); if (c) walk(c, depth + 1) }
}
walk(tree.rootNode)
