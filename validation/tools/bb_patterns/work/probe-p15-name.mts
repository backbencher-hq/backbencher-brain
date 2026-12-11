process.env.BB_NO_AUTO_REFRESH = "1"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
// mirror the gate's dir naming
const root = mkdtempSync(path.join(tmpdir(), "bb-patterns-scale-"))
mkdirSync(path.join(root, "imported", "a"), { recursive: true })
mkdirSync(path.join(root, "imported", "b"), { recursive: true })
writeFileSync(path.join(root,"imported","a","leaf.ts"), "export const SETTINGS={r:3}\nexport function neverCalledA():number{return 7}\n")
writeFileSync(path.join(root,"imported","b","leaf.ts"), "export const OTHER={r:4}\nexport function neverCalledB():number{return 8}\n")
writeFileSync(path.join(root,"imported","user.ts"), 'import "./a/leaf"\nexport function usesLeaf():number{return 1}\n')
writeFileSync(path.join(root,"package.json"), '{"name":"bb-patterns-scale","private":true}')
const { getProjectId } = await import("../../../../src/cli/index")
const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
const pid = getProjectId(root)
await indexProjectParallel(pid, root, {})
const res: any = await handler({ scope: "orphaned", limit: 500, timeBudgetMs: 0 } as any, { projectId: pid } as any)
const text = (res?.content ?? []).map((c:any)=>c.text??"").join("\n")
console.log(text.split("\n").filter((l:string)=>/orphaned_|scan:|imports:/.test(l)).join("\n"))
