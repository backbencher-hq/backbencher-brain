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
for (const src of [
  `const K = 1\ninterface Foo { a: number }\ntype M = { [K in keyof Foo]: Foo[K] }`,
  `const P = 1\ninterface Foo { a: number }\ntype M = { [P in keyof Foo]: Foo[P] }`,
  `const X = 1\ntype U<T> = T extends Array<infer X> ? X : T`,
  `const T = 1\ntype Fn = <T>(x: T) => T`,
  `interface T { x: number }\nfunction f<T>(v: T): T { return v }`,
]) {
  const t = p.parse(src)
  const r = refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  const u = uses.deriveTypeScriptUsesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}`)
  const { res } = await run(src)
  console.log("SRC", JSON.stringify(src.replace(/\n/g,"; ").slice(0,72)))
  console.log("  ORACLE refs:", r.join(" | ") || "(none)", "| uses:", u.join(" | ") || "(none)")
  console.log("  ANALYZER :", res.relationships.map((x:any)=>`${x.type}:${x.source}->${x.target}${x.metadata?.relationshipType?"("+x.metadata.relationshipType+")":""}`).join(" | "))
}
