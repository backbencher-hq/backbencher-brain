/** DOES PASSING `projectIndex` CHANGE WHAT THE ANALYZER PUBLISHES? The gate always passes one. */
import { readdirSync, readFileSync, statSync, realpathSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import * as path from "node:path"
const ROOT = path.resolve(new URL("../../../../", import.meta.url).pathname)
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const REPO = "<corpus-root>/bb_tests/repositories/FSharp.Formatting"
const F = `${REPO}/csharp/MarkdownSharpTests/source/php/markdown.php`
for (const [tag, opts] of [
  ["projectRoot only          ", { projectRoot: REPO }],
  ["projectIndex: null        ", { projectIndex: null, projectRoot: REPO }],
  ["projectIndex: {complete:f}", { projectIndex: { byRepo: new Map(), built: 0, cached: 0, damaged: 0, indexed: 0 }, projectRoot: REPO }],
] as const) {
  let res: any
  try { res = await parseFile(F, REPO, opts as any) } catch (e: any) { console.log(`[${tag}] THREW ${e.message}`); continue }
  const n = (res.symbols ?? []).filter((s: any) => String(s.name ?? "") === "_initDetab").length
  console.log(`[${tag}] symbols ${String((res.symbols ?? []).length).padStart(3)} · _initDetab decls ${n} · relationships ${(res.relationships ?? []).length}`)
}
