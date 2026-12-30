import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const { run } = await import("./probe")
// What does the analyzer emit for interface extends in the fixture?
const src = fs.readFileSync("validation/m14/fixtures/typescript/interface-extends.ts", "utf8")
const { res } = await run(src, "t.ts")
for (const r of res.relationships as any[]) console.log(r.type, r.source, "->", r.target, JSON.stringify(r.metadata))
