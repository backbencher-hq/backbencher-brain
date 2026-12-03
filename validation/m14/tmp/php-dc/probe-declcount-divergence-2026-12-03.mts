/** WHY DOES MY VERIFIER READ decls 2 WHERE THE GATE READS 0? Measured on one file. */
import { readFileSync } from "node:fs"
import * as path from "node:path"
const ROOT = path.resolve(new URL("../../../../", import.meta.url).pathname)
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const REPO = "<corpus-root>/bb_tests/repositories/FSharp.Formatting"
const FILE = `${REPO}/csharp/MarkdownSharpTests/source/php/markdown.php`
const res: any = await parseFile(FILE, REPO, { projectRoot: REPO } as any)
const hits = (res.symbols ?? []).filter((s: any) => String(s.name ?? "").includes("_initDetab") || String(s.qualifiedName ?? "").includes("_initDetab"))
console.log("symbols matching _initDetab:", hits.length)
for (const s of hits) console.log(JSON.stringify({ name: s.name, qualifiedName: s.qualifiedName, kind: s.kind, ownerName: s.ownerName, fqn: s.metadata?.fqn, line: s.range?.startLine }))
// THE KEY-INSERTION SHAPE MY VERIFIER USES — name AND qualifiedName into ONE map.
const d = new Map<string, number>()
for (const s of res.symbols ?? []) for (const k of [String(s.name ?? ""), String(s.qualifiedName ?? "")]) if (k) d.set(k, (d.get(k) ?? 0) + 1)
console.log("my-verifier declCount for _initDetab:", d.get("_initDetab") ?? 0)
