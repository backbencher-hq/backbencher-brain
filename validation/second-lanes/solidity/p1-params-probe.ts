// Is `unsafeAccess` even a parsed symbol with parameters? If not, the frame never got the bindings.
import * as fs from "node:fs"
import { ASTEngine } from "../../../src/ast/engine"

const f = process.argv[2]!
const out: any = await ASTEngine.parseFile(f, fs.readFileSync(f, "utf8"))
const names = new Set(["unsafeAccess", "unsafeAccessBytes32", "arr"])
const syms = (out?.symbols ?? []).filter((s: any) => names.has(String(s.name)))
console.log("matching symbols:", syms.length)
for (const s of syms) console.log(`  ${s.kind} ${s.name} line=${s.startLine} params=${JSON.stringify(s.parameters ?? null)}`)
