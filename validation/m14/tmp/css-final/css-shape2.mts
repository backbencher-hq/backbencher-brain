import { writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"
const root = mkdtempSync(path.join(tmpdir(), "css-sh2-"))
const p = path.join(root, "s.css")
writeFileSync(p, `.f { animation: spin 2s; color: red; }\n`)
const r: any = await parseFile(p, "repo", { projectRoot: root } as any)
console.log("keys:", Object.keys(r).join(", "))
console.log("symbols md:", JSON.stringify((r.symbols ?? []).map((s: any) => ({ n: s.name, k: s.kind, md: s.metadata })), null, 1).slice(0, 900))
