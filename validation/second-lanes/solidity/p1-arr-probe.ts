// Reproduce the exact condition: is `arr` in the bindings of any frame at the moment a yul_path is
// analysed? The analyzer's own helpers are closed over, so this replicates the frame walk on the SAME
// parse tree and reports what it would have found.
import * as fs from "node:fs"
import { ASTEngine } from "../../../src/ast/engine"

const f = process.argv[2]!
const out: any = await ASTEngine.parseFile(f, fs.readFileSync(f, "utf8"))
console.log("symbols declaring arr as a parameter:")
for (const s of out?.symbols ?? []) {
  const ps = s.parameters ?? []
  if (ps.some((p: any) => p.name === "arr")) console.log(`  ${s.kind} ${s.name} line=${s.startLine}`)
}
console.log("\nrelationships reading arr:")
let n = 0
for (const r of out?.relationships ?? []) {
  if (String(r.target) !== "arr") continue
  n++
  if (n <= 3) console.log(`  line ${r.line_number}: ${r.type} md.localBinding=${r.metadata?.localBinding}`)
}
console.log(`total arr reads: ${n}`)
