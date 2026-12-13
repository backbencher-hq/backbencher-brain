import * as fs from "node:fs"
import { ASTEngine } from "../../../src/ast/engine"
const f = process.argv[2]!
const out: any = await ASTEngine.parseFile(f, fs.readFileSync(f, "utf8"))
let nul = 0
for (const r of out?.relationships ?? []) {
  const t = String(r.target ?? "")
  if (t.includes("\u0000")) {
    nul++
    if (nul <= 3) console.log(`  ${r.type} ${JSON.stringify(t)} codes=${[...t].map(c=>c.charCodeAt(0)).join(",")}`)
  }
}
console.log(`targets containing NUL: ${nul}`)
