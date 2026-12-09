// IDX-LAT: latency measured at scale, WITH the corpus counts printed beside every
// number (SYS-014: a number taken without the corpus it was taken on is not a
// measurement — and a number taken while another process owns the store is not one
// either, which is how the campaign's GRPH-008 false filing happened).
//
// Measured per call shape, interleaved, median of N, with the machine's load average
// printed beside the result so a reader can judge whether the numbers were taken
// under load.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs"
import { loadavg } from "node:os"
import path from "node:path"
import { findDb } from "./state"
import Database from "better-sqlite3"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-lat"
const FIX = LANE + "/fixtures/scale"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })

const N_FILES = Number(process.argv[2] ?? 1000)
function corpus() {
  const db = findDb(DATA); if (!db) return null
  const d = new Database(db, { readonly: true })
  try {
    const n = (t: string) => Number((d.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c)
    const size = readFileSync(db).length
    return { files: n("brain_file"), symbols: n("brain_symbol"), rels: n("brain_relationship"), dbMB: +(size / 1048576).toFixed(1) }
  } finally { d.close() }
}
function timeIt(fn: () => void): number { const t = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - t) / 1e6 }
function call(args: any) {
  return execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26 })
}
const median = (a: number[]) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)]

function buildCorpus() {
  if (existsSync(FIX)) rmSync(FIX, { recursive: true })
  mkdirSync(path.join(FIX, "src"), { recursive: true })
  for (let i = 0; i < N_FILES; i++) {
    const dir = path.join(FIX, "src", `mod${Math.floor(i / 50)}`)
    mkdirSync(dir, { recursive: true })
    const L: string[] = []
    for (let j = 0; j < 8; j++) {
      L.push(`export function fn_${i}_${j}(x: number): number {`, `  const y = x + ${j}`, `  return y * ${i + 1}`, `}`, "")
    }
    L.push(`export function entry_${i}(): number {`)
    L.push(`  return ${Array.from({ length: 8 }, (_, j) => `fn_${i}_${j}(${j})`).join(" + ")}`)
    L.push("}")
    writeFileSync(path.join(dir, `f${i}.ts`), L.join("\n") + "\n")
  }
  console.log(`built ${N_FILES} files under ${FIX}`)
}

const main = async () => {
  console.log(`load average (before): ${loadavg().map((n) => n.toFixed(2)).join(" ")}`)
  buildCorpus()
  console.log("\n=== cold full index ===")
  const cold = timeIt(() => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env(), encoding: "utf8", timeout: 1800000, maxBuffer: 1 << 26 }))
  const c0 = corpus()!
  console.log(`cold index: ${Math.round(cold)}ms  corpus: files=${c0.files} symbols=${c0.symbols} rels=${c0.rels} db=${c0.dbMB}MB`)

  console.log("\n=== no-op latency (the SECOND call — what an agent pays when nothing changed) ===")
  const dirNoop: number[] = [], fileNoop: number[] = [], postRun: number[] = []
  const REPEATS = 5
  for (let i = 0; i < REPEATS; i++) {
    dirNoop.push(timeIt(() => call({ path: "src", mode: "dir" })))
    fileNoop.push(timeIt(() => call({ path: "src/mod0/f0.ts", mode: "file" })))
    postRun.push(timeIt(() => call({ path: ".", mode: "post" })))
  }
  const after = corpus()!
  console.log(`  dir  no-op  median=${median(dirNoop).toFixed(0)}ms  (runs: ${dirNoop.map((n) => n.toFixed(0)).join(", ")})`)
  console.log(`  file no-op  median=${median(fileNoop).toFixed(0)}ms  (runs: ${fileNoop.map((n) => n.toFixed(0)).join(", ")})`)
  console.log(`  post        median=${median(postRun).toFixed(0)}ms  (runs: ${postRun.map((n) => n.toFixed(0)).join(", ")})`)
  console.log(`  corpus after: files=${after.files} symbols=${after.symbols} rels=${after.rels} db=${after.dbMB}MB`)

  console.log("\n=== single-file edit cost at this scale ===")
  const target = path.join(FIX, "src/mod0/f0.ts")
  const orig = readFileSync(target, "utf8")
  const editTimes: number[] = []
  for (let i = 0; i < 3; i++) {
    writeFileSync(target, orig + `\nexport function added_${i}(): void {}\n`)
    editTimes.push(timeIt(() => call({ path: "src/mod0/f0.ts", mode: "file" })))
  }
  writeFileSync(target, orig)
  call({ path: "src/mod0/f0.ts", mode: "file" })
  console.log(`  file edit+reindex median=${median(editTimes).toFixed(0)}ms (runs: ${editTimes.map((n) => n.toFixed(0)).join(", ")})`)
  const fin = corpus()!
  console.log(`  final corpus: files=${fin.files} symbols=${fin.symbols} rels=${fin.rels} db=${fin.dbMB}MB`)
  console.log(`load average (after): ${loadavg().map((n) => n.toFixed(2)).join(" ")}`)
}
main()
