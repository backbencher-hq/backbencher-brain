process.env.BB_NO_AUTO_REFRESH = "1"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
const root = mkdtempSync(path.join(tmpdir(), "p15e-"))
mkdirSync(path.join(root, "imported", "a"), { recursive: true })
mkdirSync(path.join(root, "imported", "b"), { recursive: true })
writeFileSync(path.join(root,"imported","a","leaf.ts"), "export const SETTINGS={r:3}\nexport function neverCalledA():number{return 7}\n")
writeFileSync(path.join(root,"imported","b","leaf.ts"), "export const OTHER={r:4}\nexport function neverCalledB():number{return 8}\n")
writeFileSync(path.join(root,"imported","user.ts"), 'import "./a/leaf"\nexport function usesLeaf():number{return 1}\n')
writeFileSync(path.join(root,"package.json"), '{"name":"x","private":true}')
const { getProjectId } = await import("../../../../src/cli/index")
const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")
const pid = getProjectId(root)
await indexProjectParallel(pid, root, {})
const rep = await detectOrphans(pid as any, { minConfidence: 0, maxResults: 100, timeBudgetMs: 0 })
console.log("census:", rep.summary.total)
for (const f of rep.findings) console.log("  ", f.rule, f.location.symbol ?? f.location.file)
const s: any = rep.summary
console.log("importResolution:", JSON.stringify(s.importResolution))
console.log("budget phases:", JSON.stringify(s.budget?.phasesCompleted), "skipped:", JSON.stringify(s.budget?.phasesSkipped))
