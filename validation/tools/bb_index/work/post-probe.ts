// IDX-POST: does mode:"post" actually re-derive stale derived data, and does SKIPPING
// it leave derived data that other tools then answer from?
//
// The descriptor promises mode=post "re-runs the heavy derived-data phases
// (relationships/enrichment/gravity/taints/health) WITHOUT re-parsing". Both halves
// are testable and both matter:
//   (A) WITHOUT re-parsing — the parse counters must not move, and symbol rows must
//       not change. A "post" that silently re-parses is a lie about its own cost.
//   (B) It REPAIRS — after an incremental reindex leaves a derived surface stale, a
//       post run must move it back to the full-build value.
//
// The staleness is INDUCED the way the codebase's own comments describe: an
// interrupted resolution leaves `target_symbol_id IS NULL` rows, which traversal reads
// as absent, so the graph under-reports while every count still looks right.
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { findDb, fingerprint } from "./state"
import Database from "better-sqlite3"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-post"
const FIX = LANE + "/fixtures/post"
let checks = 0, failed = 0
const fails: string[] = []
const check = (l: string, ok: boolean, d = "") => { checks++; console.log(`  ${ok ? "ok  " : "FAIL"}: ${l}${d ? ` — ${d}` : ""}`); if (!ok) { failed++; fails.push(`${l} — ${d}`) } }
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
function call(args: any) {
  let raw = ""
  try { raw = execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26 }) }
  catch (e: any) { raw = String(e.stdout ?? "") + String(e.stderr ?? "") }
  let json: any = null
  const L = raw.split("\n")
  for (let i = 0; i < L.length; i++) if (L[i].trim() === "{") { try { json = JSON.parse(L.slice(i).join("\n")); break } catch {} }
  return { json, raw }
}
const q = (sql: string) => { const d = new Database(findDb(DATA)!, { readonly: true }); try { return d.prepare(sql).all() as any[] } finally { d.close() } }

const main = async () => {
  const { mkdirSync, rmSync, existsSync } = await import("node:fs")
  if (existsSync(FIX)) rmSync(FIX, { recursive: true })
  mkdirSync(path.join(FIX, "src"), { recursive: true })
  writeFileSync(path.join(FIX, "src/x.ts"), "export function x1(n: number): number {\n  return n * 3\n}\n\nexport function x2(n: number): number {\n  return x1(n) + 1\n}\n")
  writeFileSync(path.join(FIX, "src/y.ts"), "import { x1 } from \"./x\"\n\nexport function y1(n: number): number {\n  return x1(n) - 2\n}\n")
  execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env(), encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26 })

  const clean = fingerprint(findDb(DATA)!)
  const cleanUnresolved = Number((q(`SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`)[0]).c)
  const cleanRels = clean.tables["brain_relationship"].rows
  const cleanSyms = clean.tables["brain_symbol"].rows
  console.log(`clean: symbols=${cleanSyms} relationships=${cleanRels} unresolvedRelationships=${cleanUnresolved}`)

  // ── induce staleness in the DERIVED surface, keeping the rows ─────────────
  const db = new Database(findDb(DATA)!)
  const detached = db.prepare(`UPDATE brain_relationship SET target_symbol_id = NULL WHERE target_symbol_id IS NOT NULL`).run()
  db.close()
  console.log(`induced: detached ${detached.changes} relationship target(s) (the shape an interrupted resolve leaves)`)
  const staleUnresolved = Number((q(`SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`)[0]).c)
  check("staleness was really induced (derived surface is now broken)", staleUnresolved > cleanUnresolved, `${cleanUnresolved} -> ${staleUnresolved}`)
  const staleCounts = fingerprint(findDb(DATA)!)
  check("the induced staleness does NOT move the raw row counts (why counts look healthy)", staleCounts.tables["brain_relationship"].rows === cleanRels, `${staleCounts.tables["brain_relationship"].rows} vs ${cleanRels}`)

  // ── (A) post must NOT re-parse ───────────────────────────────────────────
  const before = fingerprint(findDb(DATA)!)
  const post = call({ path: ".", mode: "post" })
  const after = fingerprint(findDb(DATA)!)
  check("post runs and reports its phases", Array.isArray(post.json?.phases) && post.json.phases.length > 0, JSON.stringify(post.json?.phases?.map((p: any) => p.name)))
  check("(A) post did NOT re-parse: symbol rows are unchanged", before.tables["brain_symbol"].rows === after.tables["brain_symbol"].rows && before.tables["brain_symbol"].contentDigest === after.tables["brain_symbol"].contentDigest, `${before.tables["brain_symbol"].rows} -> ${after.tables["brain_symbol"].rows}`)
  check("(A) post did not report any parse work (no indexed/skipped parse counters)", post.json?.indexed === undefined && post.json?.skipped === undefined, JSON.stringify({ i: post.json?.indexed, s: post.json?.skipped }))
  check("post reports an integrityHealth verdict, not silence", post.json?.integrityHealth !== undefined, JSON.stringify(post.json?.integrityHealth)?.slice(0, 120))

  // ── (B) post must REPAIR the derived surface ─────────────────────────────
  const repairedUnresolved = Number((q(`SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`)[0]).c)
  check("(B) post RE-DERIVED the relationships: unresolved edges collapsed back", repairedUnresolved <= cleanUnresolved, `${staleUnresolved} -> ${repairedUnresolved} (clean=${cleanUnresolved})`)
  const repairedRels = Number((q(`SELECT COUNT(*) c FROM brain_relationship`)[0]).c)
  check("(B) post restored the relationship row count", repairedRels === cleanRels, `${repairedRels} vs ${cleanRels}`)

  // ── (C) does SKIPPING post leave stale derived data other tools answer from? ──
  const db2 = new Database(findDb(DATA)!)
  db2.prepare(`UPDATE brain_relationship SET target_symbol_id = NULL WHERE target_symbol_id IS NOT NULL`).run()
  db2.close()
  const dirtyUnresolved = Number((q(`SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`)[0]).c)
  const search = (() => { try { return execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_search", "--dir", FIX, "--args", JSON.stringify({ mode: "symbols", query: "x1", limit: 3 })], { cwd: REPO, env: env(), encoding: "utf8", timeout: 240000, maxBuffer: 1 << 26 }) } catch (e: any) { return String(e.stdout ?? "") + String(e.stderr ?? "") } })()
  console.log(`  after inducing staleness WITHOUT running post: unresolved=${dirtyUnresolved}`)
  console.log("  bb_search still answers (it reads symbols, not the derived edges) — first line:")
  console.log("    " + search.trim().split("\n")[0])
  check("(C) the stale derived surface is left in place when post is skipped (this is the remediation's reason to exist)", dirtyUnresolved > cleanUnresolved, `${cleanUnresolved} -> ${dirtyUnresolved}`)
  // restore
  call({ path: ".", mode: "post" })
  const finalUnresolved = Number((q(`SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`)[0]).c)
  check("(C) a final post run repairs it again (the remediation is repeatable)", finalUnresolved <= cleanUnresolved, `${dirtyUnresolved} -> ${finalUnresolved}`)

  console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks, failures: ${JSON.stringify(fails, null, 1)}`)
  process.exitCode = failed === 0 ? 0 : 1
}
main()
