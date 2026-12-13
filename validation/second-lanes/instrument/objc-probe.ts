import * as fs from "node:fs"
import { ASTEngine } from "../../../src/ast/engine"

const f = process.argv[2]!
const out: any = await ASTEngine.parseFile(f, fs.readFileSync(f, "utf8"))
for (const r of (out.relationships ?? []).slice(0, 10)) {
  console.log(JSON.stringify({ type: r.type, target: r.target, md: r.metadata }))
}
