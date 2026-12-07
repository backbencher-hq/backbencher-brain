// SCOPE-PRECISE count of the Fix-1 class: a READ of a for-in/of HEADER binding (written
// `for (const e of xs)`) that is emitted with a BARE target instead of a local-binding claim.
// The read is attributed to a loop only when its line lies INSIDE that loop's body.
import { readFileSync } from "node:fs"
import * as path from "node:path"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const { getParser } = await import(path.join(ROOT, "src/ast/engine.ts"))
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const files = readFileSync(path.join(ROOT, ".tmp-js-lane/js_files.txt"), "utf8").split(/\n/).filter(Boolean)
const parser = await getParser("javascript")
let heads = 0, reads = 0, unclaimed = 0
const ex = []
for (const rel of files) {
  const abs = path.join(ROOT, rel); const root = path.dirname(abs)
  let src; try { src = readFileSync(abs, "utf8") } catch { continue }
  const tree = parser.parse(src)
  const loops = []   // { name, lineStart, lineEnd, bodyStart, bodyEnd }
  const walk = (n) => {
    if (n.type === "for_in_statement") {
      const k = n.childForFieldName("kind")?.text ?? ""
      const left = n.childForFieldName("left")
      const body = n.childForFieldName("body")
      if ((k === "const" || k === "let" || k === "var") && left && body) {
        const names = []
        const add = (m) => { if (m.type === "identifier" && m.text) names.push(m.text); for (let i = 0; i < m.namedChildCount; i++) add(m.namedChild(i)) }
        add(left)
        for (const nm of names) { heads++; loops.push({ name: nm, s: body.startIndex, e: body.endIndex, ls: body.startPosition.row + 1, le: body.endPosition.row + 1 }) }
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i))
  }
  walk(tree.rootNode); tree.delete?.()
  if (!loops.length) continue
  let r = null
  try { r = await parseFile(abs, root, { projectRoot: root, admittedExtensions: ["js","jsx","mjs","cjs"] }) } catch { continue }
  for (const x of r?.relationships ?? []) {
    if (x.type !== "uses") continue
    const t = String(x.target ?? "")
    const leaf = t.split("\u0000").pop()
    const line = x.line_number ?? 0
    for (const L of loops) {
      if (L.name !== leaf) continue
      if (!(line >= L.ls && line <= L.le)) continue
      reads++
      if (!t.includes("\u0000")) { unclaimed++; if (ex.length < 6) ex.push([rel, line, t]) }
    }
  }
}
console.log(JSON.stringify({ loopHeaderBindings: heads, readsInsideTheirLoop: reads, readsWithoutClaim: unclaimed, examples: ex }, null, 1))
