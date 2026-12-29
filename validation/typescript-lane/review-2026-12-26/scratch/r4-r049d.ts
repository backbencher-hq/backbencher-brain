import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
const uses: any = await import(path.join(ROOT, "script/m14/oracles/typescript-uses.ts"))
const { run } = await import("./probe")
for (const [n, src] of [
  ["destructuredParam", `function f({ el$ }: { el$: any }){ return el$.value }`],
  ["destructuredParamRead", `curl({ el$ }: Opt, store: any){ el$ }`],
  ["paramReadEl", `function f(el$: any){ return el$.value }`],
  ["nestedReadParam", `function f({ el$ }: Opt){ onMounted(() => { el$.value }) }`],
  ["localArrayRead", `function f(el$: any){ const treeItems = Array.from(el$.value); return treeItems }`],
  ["localDeclRead", `function f(){ const v: number = g(); return v }`],
  ["nestedFnLocalRead", `function f({ el$ }: Opt){ function can(items: any[]){ return el$.value } return can }`],
] as Array<[string,string]>) {
  const t = p.parse(src)
  const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)
  const u = uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`)
  const { res } = await run(src, "t.ts")
  console.log("== " + n)
  console.log("   truth R:", r.join(",")||"-", "| truth U:", u.join(",")||"-")
  console.log("   analyz R:", (res.relationships as any[]).filter(x=>x.type==="references").map(x=>`${x.source}->${x.target}`).join(",")||"-", "| analyz U:", (res.relationships as any[]).filter(x=>x.type==="uses").map(x=>`${x.source}->${x.target}`).join(",")||"-")
}
