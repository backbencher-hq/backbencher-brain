import { ASTEngine } from "../../../src/ast/engine"
import * as fs from "node:fs"
const f = process.argv[2]!
const content = fs.readFileSync(f, "utf8")
const out: any = await ASTEngine.parseFile(f, content)
const names = (out?.symbols ?? []).map((s: any) => s.name)
const want = process.argv.slice(3)
console.log("file", f, "symbols", names.length, "rels", (out?.relationships ?? []).length)
for (const w of want) {
  const hits = (out?.symbols ?? []).filter((s: any) => s.name === w)
  console.log(w, hits.length, hits.slice(0, 3).map((s: any) => JSON.stringify(s.range ?? s.range)).join(","))
}
console.log("symbol names sample:", names.slice(0, 40).join(" "))
