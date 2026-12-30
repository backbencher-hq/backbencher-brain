import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
const { run } = await import("./probe")
for (const [rel, from] of [
  ["packages/components/tree-v2/src/types.ts", "TreeOptionProps"],
  ["packages/components/anchor/src/constants.ts", "AnchorContext"],
  ["packages/utils/vue/validator.ts", "isValidDatePickType"],
  ["packages/utils/raf.ts", "rAF"],
  ["packages/components/timeline/src/timeline.ts", "setup"],
] as Array<[string,string]>) {
  const src = fs.readFileSync(process.env.HOME + "/bb_tests/repositories/element-plus/" + rel, "utf8")
  const t = p.parse(src)
  const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).filter((e:any)=>e.from===from).map((e:any)=>`${e.target}:${e.why}`)
  const { res } = await run(src, rel)
  const a = (res.relationships as any[]).filter(x=>x.type==="references" && x.source===from).map(x=>x.target)
  console.log("== " + rel, from)
  console.log("   truth:", r.join(",")||"-")
  console.log("   analyz:", a.join(",")||"-")
}
