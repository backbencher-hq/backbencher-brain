import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const refs: any = await import(path.join(ROOT, "script/m14/oracles/typescript-references.ts"))
const src = `interface UseKeydownOption {
  el$: any
}
export function useKeydown({ el$ }: UseKeydownOption, store: any) {
  const ns = 1
  function canNodeFocus(treeItems: any[], nextIndex: number): boolean {
    const currentNode = treeItems[nextIndex]
    return !!currentNode
  }
  return canNodeFocus
}
`
const t = p.parse(src)
console.log("truth R:", refs.deriveTypeScriptReferencesTruth(t.rootNode).map((e:any)=>`${e.from}->${e.target}:${e.why}`).join(" | "))
