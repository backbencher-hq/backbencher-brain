// IDX-LAT2: the tool's OWN cost, isolated from process startup.
//
// The first latency probe measured `npx tsx src/cli/index.ts tool bb_index …` wall
// time and got ~4.7–5.5 s for a no-op — and a bare `npx tsx src/cli/index.ts version`
// costs 4.6–7.3 s on this machine. So that number was the TS loader, not bb_index, and
// reporting it as the tool's latency would have been exactly the kind of
// measurement-shaped claim this campaign keeps having to withdraw.
//
// This probe imports the handler and drives it IN PROCESS, so the number is the work:
// resolve project -> handler -> indexer -> answer.
import { loadavg } from "node:os"
import { findDb } from "./state"
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const DATA = REPO + "/validation/tools/bb_index/bbdata-lat"
const FIX = REPO + "/validation/tools/bb_index/fixtures/scale"
process.env.BB_DATA_DIR = DATA
process.env.BB_NO_AUTO_REFRESH = "1"

function corpus() {
  const db = findDb(DATA); if (!db) return null
  const d = new Database(db, { readonly: true })
  try {
    const n = (t: string) => Number((d.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c)
    return { files: n("brain_file"), symbols: n("brain_symbol"), rels: n("brain_relationship"), dbMB: +(readFileSync(db).length / 1048576).toFixed(1) }
  } finally { d.close() }
}
const median = (a: number[]) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)]

const main = async () => {
  console.log(`load average: ${loadavg().map((n) => n.toFixed(2)).join(" ")}`)
  console.log("corpus:", JSON.stringify(corpus()))
  // The CLI builds the tool context exactly like this (`cmdTool`): it maps the
  // directory to a project id and passes the directory through. Reproducing that
  // pairing in-process is what makes this a measurement of the TOOL rather than of
  // the shell around it.
  const { getProjectId } = await import(REPO + "/src/util/project-id")
  const t0 = performance.now()
  const projectId = getProjectId(FIX)
  const resolveMs = performance.now() - t0
  console.log(`project id (one-time, shared): ${resolveMs.toFixed(2)}ms -> ${projectId}`)
  const { handler } = await import(REPO + "/src/mcp/tools/bb_index/handler")

  const ctx = { projectId: projectId as any, projectPath: FIX }
  const run = async (args: any) => {
    const t = performance.now()
    const r: any = await handler(args, ctx as any)
    const ms = performance.now() - t
    const text = (r?.content?.[0]?.text ?? "") as string
    let json: any = null; try { json = JSON.parse(text) } catch {}
    return { ms, json, isError: r?.isError === true }
  }

  console.log("\n=== in-process no-op (the tool's own work, startup excluded) ===")
  const dir: number[] = [], file: number[] = [], post: number[] = []
  await run({ path: "src", mode: "dir" }) // warm: first call initialises the DB handle
  for (let i = 0; i < 7; i++) {
    dir.push((await run({ path: "src", mode: "dir" })).ms)
    file.push((await run({ path: "src/mod0/f0.ts", mode: "file" })).ms)
    post.push((await run({ path: ".", mode: "post" })).ms)
  }
  console.log(`  dir  no-op  median=${median(dir).toFixed(1)}ms  p95=${dir.slice().sort((a,b)=>a-b)[dir.length-2].toFixed(1)}ms  runs=[${dir.map((n) => n.toFixed(0)).join(", ")}]`)
  console.log(`  file no-op  median=${median(file).toFixed(1)}ms  runs=[${file.map((n) => n.toFixed(0)).join(", ")}]`)
  console.log(`  post        median=${median(post).toFixed(1)}ms  runs=[${post.map((n) => n.toFixed(0)).join(", ")}]`)
  console.log("  corpus after:", JSON.stringify(corpus()))

  console.log("\n=== in-process single-file edit ===")
  const target = FIX + "/src/mod0/f0.ts"
  const orig = readFileSync(target, "utf8")
  const edits: number[] = []
  for (let i = 0; i < 3; i++) {
    const { writeFileSync } = await import("node:fs")
    writeFileSync(target, orig + `\nexport function extra_${i}(): void {}\n`)
    edits.push((await run({ path: "src/mod0/f0.ts", mode: "file" })).ms)
  }
  const { writeFileSync } = await import("node:fs")
  writeFileSync(target, orig)
  await run({ path: "src/mod0/f0.ts", mode: "file" })
  console.log(`  file edit+reindex median=${median(edits).toFixed(0)}ms runs=[${edits.map((n) => n.toFixed(0)).join(", ")}]`)
  console.log("  final corpus:", JSON.stringify(corpus()))
  console.log(`load average (after): ${loadavg().map((n) => n.toFixed(2)).join(" ")}`)
}
main().catch((e) => { console.error("PROBE FAILED:", e?.stack ?? e); process.exitCode = 1 })
