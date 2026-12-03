/** IS `_initDetab` IN THE GATE'S KEY SPACE? Replicated with the gate's exact call, both index arms. */
import { readFileSync } from "node:fs"
import * as path from "node:path"
const ROOT = path.resolve(new URL("../../../../", import.meta.url).pathname)
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const REPO = "<corpus-root>/bb_tests/repositories/FSharp.Formatting"
const FILE = `${REPO}/csharp/MarkdownSharpTests/source/php/markdown.php`
for (const [arm, opts] of [["no index", { projectRoot: REPO }], ["index:null", { projectIndex: null, projectRoot: REPO }]] as const) {
  const res: any = await parseFile(FILE, REPO, opts as any)
  const hit = (res.symbols ?? []).filter((s: any) => String(s.name ?? "") === "_initDetab")
  console.log(`[${arm}] symbols ${(res.symbols ?? []).length} · _initDetab decls ${hit.length} · ${JSON.stringify(hit.map((s: any) => ({ kind: s.kind, q: s.qualifiedName, fqn: s.metadata?.fqn, line: s.range?.startLine })))}`)
}
