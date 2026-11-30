import { getParser } from "../../../src/ast/engine"
import { readFileSync } from "node:fs"
const p: any = await getParser("swift")
const src = readFileSync("/home/ishaq2321/bb_tests/repositories/ghostty/macos/Sources/Features/About/CyclingIconView.swift","utf8")
const tree = p.parse(src)
function findChildByType(n: any, t: string): any {
  for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(!c)continue; if(c.type===t) return c; const r=findChildByType(c,t); if(r) return r}
  return null
}
function find(n: any, out: any[]) { if (n.type==="class_body") out.push(n); for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) find(c,out)} return out }
for (const cb of find(tree.rootNode, [])) {
  for (let i=0;i<cb.namedChildCount;i++){
    const m = cb.namedChild(i)
    if (!m || m.type!=="property_declaration") continue
    const pat = findChildByType(m,"pattern")
    if (!pat || !m.text.startsWith("var body")) continue
    const ta = findChildByType(m,"type_annotation")
    console.log(`body prop: pattern="${pat.text}" typeAnno="${ta?.text}"`)
    const cp = findChildByType(m,"computed_property")
    console.log(`  computed=${!!cp}`)
    const st = cp ? findChildByType(cp,"statements") : null
    const e = st?.namedChild(0)
    console.log(`  stmt top=${e?.type} text="${(e?.text??"").split("\n")[0].slice(0,40)}"`)
    const callee = e ? (findChildByType(e,"simple_identifier")||findChildByType(e,"identifier")) : null
    console.log(`  callee="${callee?.text}"`)
  }
}
