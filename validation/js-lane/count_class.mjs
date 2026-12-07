// TWO COUNTS, each a pure function of the analyzer's output on the SAME 117 files:
//   A  rows at the bare-identifier READ site that carry the FALSE field marker
//   B  reads of a for-in/of HEADER binding that fail to get a local-binding claim
import { readFileSync } from "node:fs"
import * as path from "node:path"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const { getParser } = await import(path.join(ROOT, "src/ast/engine.ts"))
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const files = readFileSync(path.join(ROOT, ".tmp-js-lane/js_files.txt"), "utf8").split(/\n/).filter(Boolean)
const parser = await getParser("javascript")
let falseMarker = 0, loopUnclaimed = 0, loopTotal = 0
const exA = [], exB = []
for (const rel of files) {
  const abs = path.join(ROOT, rel); const root = path.dirname(abs)
  let src; try { src = readFileSync(abs, "utf8") } catch { continue }
  // the loop-head bindings WRITTEN in this file, and the line each is declared on
  const tree = parser.parse(src)
  const heads = new Set()
  const walk = (n) => {
    if (n.type === "for_in_statement") {
      const k = n.childForFieldName("kind")?.text ?? ""
      if (k === "const" || k === "let" || k === "var") {
        const left = n.childForFieldName("left")
        if (left) { const add = (m) => { if (m.type === "identifier" && m.text) heads.add(m.text); for (let i = 0; i < m.namedChildCount; i++) add(m.namedChild(i)) }; add(left) }
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i))
  }
  walk(tree.rootNode); tree.delete?.()
  let r = null
  try { r = await parseFile(abs, root, { projectRoot: root, admittedExtensions: ["js","jsx","mjs","cjs"] }) } catch { continue }
  for (const x of r?.relationships ?? []) {
    const md = x.metadata ?? {}
    // A: the false field marker — a bare identifier read that also claims a member was written
    if (md.isFieldAccess === true && md.bareRead === true && md.chainRoot !== true && md.callReceiver !== true) {
      falseMarker++
      if (exA.length < 5) exA.push([rel, x.line_number, String(x.target)])
    }
    // B: a read of a loop-header binding that did NOT get a claim
    const leaf = String(x.target ?? "").split("\u0000").pop()
    if (heads.has(leaf) && x.type === "uses" && !String(x.target).includes("\u0000") && md.isFieldAccess !== undefined) {
      loopTotal++
      if (md.localBinding !== true) { loopUnclaimed++; if (exB.length < 5) exB.push([rel, x.line_number, String(x.target)]) }
    }
  }
}
console.log(JSON.stringify({ falseFieldMarker: falseMarker, examplesA: exA,
  loopHeaderReads: loopTotal, loopHeaderReadsUnclaimed: loopUnclaimed, examplesB: exB }, null, 1))
