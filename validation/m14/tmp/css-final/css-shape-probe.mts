/** WHAT IS A DECLARATION, and what does the analyzer publish for `animation: spin`? */
import { writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"
const root = mkdtempSync(path.join(tmpdir(), "css-shape-"))
const p = path.join(root, "s.css")
writeFileSync(p, `@keyframes spin { from { opacity: 0 } to { opacity: 1 } }\n.f { animation: spin 2s ease-in infinite;\n     color: red; }\n`)
const r: any = await parseFile(p, "repo", { projectRoot: root } as any)
console.log("top-level keys:", Object.keys(r).join(", "))
console.log("declaration count:", (r.declarations ?? []).length)
for (const d of (r.declarations ?? []).slice(0, 8)) console.log("  decl:", JSON.stringify(d))
console.log("symbols:")
for (const s of (r.symbols ?? []) as any[]) console.log(`  ${s.kind} ${s.name}  md=${JSON.stringify(s.metadata ?? {})}`)
console.log("relationships:")
for (const x of (r.relationships ?? []) as any[]) console.log(`  ${x.type} ${x.source} -> ${x.target} md=${JSON.stringify(x.metadata ?? {})}`)
