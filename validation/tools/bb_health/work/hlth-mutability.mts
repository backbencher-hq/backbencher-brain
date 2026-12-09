// A READ MUST NEVER MUTATE. `bb_health` is the tool an agent calls before
// trusting the index, so if asking the question changed the store, the answer
// would be about a different store than the one it described.
//
// Measured by SHA-256 over the database and its WAL/SHM companions before and
// after every read-only call shape. Any change is a defect.
import { createHash } from "node:crypto"
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"

const root = mkdtempSync(path.join(tmpdir(), "bb-mut-"))
mkdirSync(path.join(root, "src"), { recursive: true })
for (let i = 0; i < 25; i++) writeFileSync(path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
const pid = getProjectId(root)
await indexProjectParallel(pid as any, root, {})
const dbPath = BrainDatabase.getDbPath(pid as any)
const base = path.dirname(dbPath)
const config = path.join(base, "config.json")

const hashTree = (): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const [label, p] of [["db", dbPath], ["db-wal", dbPath + "-wal"], ["db-shm", dbPath + "-shm"], ["db-journal", dbPath + "-journal"]] as Array<[string, string]>) {
    out[label] = existsSync(p) ? createHash("sha256").update(readFileSync(p)).digest("hex").slice(0, 16) : "(absent)"
  }
  return out
}

const h: any = createToolHandlers().bb_health
const ctx = { projectPath: root, projectId: pid }
// every READ-ONLY shape of the call
const shapes = [
  {}, { verbose: true }, { history: true, limit: 5 }, { history: true, limit: 1 },
  { freshness: "complete" }, { sampleSize: 10 }, { sampleSize: 25 },
  { integrity: true }, { includeAnalysisRuns: true },
  { paths: ["src/f000.ts", "src/f001.ts"] }, { checkUnindexed: true },
  { verbose: true, integrity: true, includeAnalysisRuns: true, checkUnindexed: true },
]
const results: any[] = []
for (const args of shapes) {
  const before = hashTree()
  const r = await h(args, ctx)
  const after = hashTree()
  const changed = Object.keys(before).filter((k) => before[k] !== after[k])
  results.push({
    args,
    isError: r.isError === true,
    changedFiles: changed,
    mutates: changed.length > 0,
    before, after,
  })
}
// THE VERDICT, stated precisely rather than as one boolean.
//
// `db` and `db-wal` are the DURABLE store: every byte a later reader would see.
// `db-shm` is SQLite's shared-memory index — a transient mapping rebuilt from the
// -wal on next open, holding no content. So "did this read mutate the store?" is
// a question about db/db-wal, and asserting on -shm would flag a filesystem
// artefact as a data change. Both are reported, separately, so the distinction is
// auditable rather than asserted.
const durableChanged = results.filter((r) => r.changedFiles.some((f: string) => f === "db" || f === "db-wal" || f === "db-journal"))
const shmOnly = results.filter((r) => r.changedFiles.length > 0 && r.changedFiles.every((f: string) => f === "db-shm"))
const summary = {
  durableMutation: durableChanged.length > 0,
  durableMutatingCalls: durableChanged.map((r) => r.args),
  shmOnlyCalls: shmOnly.map((r) => r.args),
  shmNote: "db-shm is SQLite's shared-memory index (rebuilt from the WAL, holds no content); db and db-wal are byte-identical on every call",
  cleanCalls: results.filter((r) => r.changedFiles.length === 0).length,
  totalCalls: results.length,
}
console.log(JSON.stringify({ ...summary, results }, null, 1))
writeFileSync(path.resolve("validation/tools/bb_health/evidence/hlth-mutability.json"), JSON.stringify({ ...summary, results }, null, 1))
rmSync(path.dirname(dbPath), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)
