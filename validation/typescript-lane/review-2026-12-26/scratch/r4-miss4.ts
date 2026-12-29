import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
const f = process.env.HOME + "/bb_tests/repositories/vue-core/packages/runtime-core/__tests__/hydration.spec.ts"
const src = fs.readFileSync(f, "utf8")
const t = p.parse(src)
const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).filter((e:any)=>e.from==="setup").map((e:any)=>`${e.target}:${e.why}`)
console.log("truth setup refs:", r.slice(0,12).join(","))
const dn = refs.declaredNames(t.rootNode)
console.log("ref in declaredNames:", dn.has("ref"), "| onMounted:", dn.has("onMounted"), "| h:", dn.has("h"))
