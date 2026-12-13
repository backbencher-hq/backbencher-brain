// Why is `arr` (a Solidity function parameter read inside inline assembly) not in the frame's bindings?
import * as fs from "node:fs"
import { ASTEngine } from "../../../src/ast/engine"

const f = process.argv[2]!
const out: any = await ASTEngine.parseFile(f, fs.readFileSync(f, "utf8"))
for (const r of out?.relationships ?? []) {
  const t = String(r.target ?? "")
  if (t !== "arr" && t !== "self" && t !== "retval") continue
  const md = r.metadata ?? {}
  console.log(
    `${r.line_number}: ${r.type} -> ${t} | localBinding=${md.localBinding} isYulVariableRead=${md.isYulVariableRead}`,
  )
}
// does the FUNCTION declare arr as a parameter?
const syms = (out?.symbols ?? []).filter((s: any) => ["arr", "self", "retval"].includes(String(s.name)))
console.log("\nsymbols with those names:", JSON.stringify(syms.map((s: any) => ({ n: s.name, k: s.kind, l: s.startLine }))))
