import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules/web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs = await import("../../../../script/m14/oracles/typescript-references.ts")
const uses = await import("../../../../script/m14/oracles/typescript-uses.ts")
const { run } = await import("./probe")
const cases: Array<[string,string]> = [
  ["call-typearg-in-init", `interface Lang { a: number }\nconst o = { locale: { type: definePropType<Lang>(Object) } }`],
  ["assign-typearg", `interface Lang { a: number }\nexport const x = foo<Lang>()`],
  ["annotated-decl", `interface Lang { a: number }\nexport const x: Lang = { a: 0 }`],
]
for (const [n, src] of cases) {
  const root = p.parse(src).rootNode
  console.log("==", n)
  console.log("   oracle refs:", [...(refs as any).deriveTypeScriptReferencesTruth(root)].map((e:any)=>`${e.from}->${e.target}`).join(", ")||"-")
  console.log("   oracle uses:", [...(uses as any).deriveTypeScriptUsesTruth(root)].map((e:any)=>`${e.from}->${e.target}`).join(", ")||"-")
  const { res } = await run(src, "t.ts")
  console.log("   analyzer refs:", (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}(${r.metadata?.relationshipType})`).join(", ")||"-")
  console.log("   analyzer uses:", (res.relationships as any[]).filter(r=>r.type==="uses").map(r=>`${r.source}->${r.target}`).join(", ")||"-")
}
