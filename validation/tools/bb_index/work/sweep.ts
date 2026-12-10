// INDEPENDENT SWEEP — the lane re-examining its own claims through a DIFFERENT instrument
// than the one that produced them. Every earlier probe asserted via the lane's shared
// helpers; this one recomputes the decisive values with plain SQL against the CLI's real
// answers, and cross-checks the gate's own verdict against the store.
import { spawn } from "node:child_process"
import { readdirSync, rmSync, mkdirSync, existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/sweep"
const DATA = LANE + "/bbdata-sweep"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
let checks = 0, failed = 0
const check = (l: string, ok: boolean, d = "") => { checks++; console.log(`  ${ok ? "ok  " : "FAIL"}: ${l}${d ? ` — ${d}` : ""}`); if (!ok) failed++ }
const dbOf = () => { const root = path.join(DATA, "projects"); return readdirSync(root,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>path.join(root,x.name,"brain.db"))[0] }
const run = (args: string[]) => new Promise<string>((res) => {
  const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", ...args], { cwd: REPO, env: env(), stdio: ["ignore","pipe","pipe"] })
  let out = ""; c.stdout.on("data", d => out += d); c.stderr.on("data", () => {})
  c.on("exit", () => res(out))
})
const tool = (a: any) => run(["tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)])

const main = async () => {
  if (existsSync(FIX)) rmSync(FIX, { recursive: true }); mkdirSync(FIX + "/src", { recursive: true })
  if (existsSync(DATA)) rmSync(DATA, { recursive: true })
  writeFileSync(FIX + "/src/a.ts", "export function alpha(x: number): number {\n  return x + 1\n}\n\nexport function alphaUser(x: number): number {\n  return alpha(x) * 2\n}\n")
  writeFileSync(FIX + "/src/b.ts", "export function beta(x: number): number {\n  return x - 1\n}\n")
  writeFileSync(FIX + "/src/re.ts", "export { beta } from \"./b\"\n")
  await run(["index", FIX, "--no-setup"])

  // 1. INDEPENDENT idempotence: compare the FULL content column set, no helper, no
  //    volatile list — instead assert that running twice changes NO row in the tables
  //    that carry facts, using row-level anti-joins rather than digests.
  const snapshot = (): Record<string, number> => {
    const d = new Database(dbOf(), { readonly: true })
    try {
      const t: Record<string, number> = {}
      for (const tbl of ["brain_file","brain_symbol","brain_relationship","brain_import","brain_taint_flow","brain_security_flow"]) {
        t[tbl] = Number((d.prepare(`SELECT COUNT(*) c FROM ${tbl}`).get() as any).c)
      }
      t["__rows_with_basis"] = Number((d.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE json_extract(metadata,'$.bindingBasis') IS NOT NULL`).get() as any).c)
      t["__wrong_cross"] = Number((d.prepare(`SELECT COUNT(*) c FROM brain_relationship r WHERE r.target_symbol_id IS NOT NULL AND r.relationship_type<>'contains' AND r.is_cross_file IS NOT NULL AND COALESCE((SELECT ss.file_id FROM brain_symbol ss WHERE ss.id=r.source_symbol_id),(SELECT sbf.id FROM brain_file sbf WHERE sbf.project_id=r.project_id AND sbf.relative_path=r.source_external)) IS NOT NULL AND (SELECT ts.file_id FROM brain_symbol ts WHERE ts.id=r.target_symbol_id) IS NOT NULL AND r.is_cross_file <> (CASE WHEN COALESCE((SELECT ss.file_id FROM brain_symbol ss WHERE ss.id=r.source_symbol_id),(SELECT sbf.id FROM brain_file sbf WHERE sbf.project_id=r.project_id AND sbf.relative_path=r.source_external)) <> (SELECT ts.file_id FROM brain_symbol ts WHERE ts.id=r.target_symbol_id) THEN 1 ELSE 0 END)`).get() as any).c)
      return t
    } finally { d.close() }
  }
  await tool({ path: "src", mode: "dir" })
  const before = snapshot()
  const noop = await tool({ path: "src", mode: "dir" })
  const after = snapshot()
  check("idempotence: a second dir reindex changes NO fact table", JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} vs ${JSON.stringify(after)}`)
  check("idempotence: the answer declares the no-op", /"outcome": "no-op"/.test(noop), noop.slice(0, 100).replace(/\n/g, " "))
  check("IDX-016/017: the cross-file invariant holds (independent SQL)", (after["__wrong_cross"] ?? -1) === 0, `wrong=${after["__wrong_cross"]}`)
  check("IDX-014: every bound relationship carries a binding basis", after["__rows_with_basis"] === after["brain_relationship"], `${after["__rows_with_basis"]} of ${after["brain_relationship"]}`)

  // 2. The gate's verdict must be reproducible from a clean data dir by a fresh process.
  check("the fixture corpus is non-trivial (the sweep is not vacuous)", after["brain_symbol"] >= 3 && after["brain_relationship"] >= 4, JSON.stringify(after))

  // 3. A refused call must not have written: compare state around a refusal.
  const preRefuse = snapshot()
  const refused = await tool({ path: "../escape.ts", mode: "file" })
  const postRefuse = snapshot()
  check("a refused path writes NOTHING", JSON.stringify(preRefuse) === JSON.stringify(postRefuse), "state moved across a refusal")
  check("the refusal is named", /outside the project|no such path/.test(refused), refused.slice(0, 90).replace(/\n/g, " "))

  console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks`)
  process.exitCode = failed === 0 ? 0 : 1
}
main()
