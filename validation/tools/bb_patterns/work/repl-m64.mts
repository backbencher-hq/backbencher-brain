process.env.BB_DATA_DIR = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/bbdata"
process.env.BB_NO_AUTO_REFRESH = "1"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
const { getProjectId } = await import("<corpus-root>/mcp/backbencher-brain/src/cli/index")
const { indexProjectParallel } = await import("<corpus-root>/mcp/backbencher-brain/src/ast/parallel-indexer")
const { BrainDatabase } = await import("<corpus-root>/mcp/backbencher-brain/src/brain/database")
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const root = mkdtempSync(path.join(tmpdir(), "repl-m64-"))
mkdirSync(path.join(root, "src"), { recursive: true })
const w = (f: string, s: string) => writeFileSync(path.join(root, "src", f), s)
w("selfloop.ts", "export class SelfLoopTarget { run(): number { return 1 } }\n")
w("inferred.ts", "export class InferredTarget { run(): number { return 2 } }\n")
w("lowconf.ts", "export class LowConfTarget { run(): number { return 3 } }\n")
w("clean.ts", "export class CleanTarget { onlyRun(): number { return 4 } }\n")
w("lonely.ts", "export class LonelyTarget { run(): number { return 5 } }\n")
w("unanchored.ts", "export class UnanchoredOnlyTarget { onlyRunHere(): number { return 6 } }\nexport class AnchorInSameFile { anchorRun(): number { return 7 } }\n")
w("ambiguous.ts", "export class UnanchoredOnlyTarget { otherRun(): number { return 8 } }\n")
w("caller.ts", 'import { CleanTarget } from "./clean"\nimport { AnchorInSameFile } from "./unanchored"\nexport function callerOne(): number { return new CleanTarget().onlyRun() + new AnchorInSameFile().anchorRun() }\n')
const projectId = getProjectId(root)
await indexProjectParallel(projectId, root, {})
const Database = (await import("better-sqlite3")).default
const db = new Database(BrainDatabase.getDbPath(projectId), { readonly: true })
const idOf = (n: string) => (db.prepare("SELECT s.id FROM brain_symbol s WHERE s.project_id=? AND s.name=?").get(projectId, n) as any).id
const caller = idOf("callerOne")
const now = Date.now()
const rw = new Database(BrainDatabase.getDbPath(projectId))
const insert = rw.prepare("INSERT INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, source_external, target_external, relationship_type, confidence, is_cross_file, metadata, time_created) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
const mk = (t: string) => `${projectId}:m64:${t}`
const sl = idOf("SelfLoopTarget"); const inf = idOf("InferredTarget"); const lc = idOf("LowConfTarget")
insert.run(mk("selfloop"), projectId, sl, sl, "SelfLoopTarget", "TaskLib.SelfLoopTarget", "overrides", 0.99, 0, JSON.stringify({ isOverride: true, reasonCode: "first-parent-guess", evidenceClass: "inferred" }), now)
insert.run(mk("inferred"), projectId, caller, inf, "callerOne", "InferredTarget", "overrides", 0.99, 0, JSON.stringify({ isOverride: true, evidenceClass: "inferred" }), now)
insert.run(mk("lowconf"), projectId, caller, lc, "callerOne", "LowConfTarget", "calls", 0.5, 0, JSON.stringify({ evidenceClass: "structural" }), now)
rw.close()
const rep = await detectOrphans(projectId as any, { minConfidence: 0, maxResults: 1000 })
const names = new Set(rep.findings.filter((f: any) => f.rule !== "orphaned_file").map((f: any) => f.location.symbol))
console.log("candidates:", rep.summary.candidatesTotal, "names:", [...names].sort().join(","))
console.log("has SelfLoopTarget:", names.has("SelfLoopTarget"), "InferredTarget:", names.has("InferredTarget"), "LowConfTarget:", names.has("LowConfTarget"))
console.log("unverified:", JSON.stringify((rep.summary as any).unverifiedUsageEdges?.byReason))
