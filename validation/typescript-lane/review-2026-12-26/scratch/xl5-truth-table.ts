// Round-5 C truth table: per-mechanism facts/links + negatives on the fixture,
// and the element-plus store census with links re-derived under current code.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { execFileSync } from "node:child_process"
import Database from "better-sqlite3"

const ROOT = resolve(import.meta.dirname, "../../../..")
const FIXTURE = join(ROOT, "validation/cross-language-fixtures/bridge-contract")
const ROOT5 = join(ROOT, ".ts-store-r5")
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"

async function main() {
  // 1. element-plus store: facts/links under current pairing rules (re-pair into a WORK copy
  //    so the lead's baseline store is not mutated by a probe).
  const work = mkdtempSync(join(tmpdir(), "bb-xl5-store-"))
  const cp = join(work, "brain.db")
  cpSync(join(ROOT5, "projects", PID, "brain.db"), cp)
  process.env.BB_DATA_DIR = ROOT5
  process.env.BB_NO_AUTO_REFRESH = "1"
  const db = new Database(cp)
  const { pairStoredBridgeFacts } = await import("../../../../src/ast/bridge-pairing.ts")
  const rawDb = { prepare: (s: string) => db.prepare(s), run: (s: string) => db.prepare(s).run(), transaction: (f: any) => db.transaction(f) }
  const out = pairStoredBridgeFacts(rawDb as any, PID)
  console.log("== element-plus store (work copy): re-paired under current code ==")
  console.log("facts", out.facts, "links", out.links, "byMechanism", JSON.stringify(out.byMechanism), "card", JSON.stringify(out.linksByCardinality))
  const links = db.prepare(`SELECT mechanism, define_language dl, request_language rl, count(*) c FROM brain_bridge_link WHERE project_id=? GROUP BY 1,2,3 ORDER BY c DESC`).all(PID) as any[]
  console.log("links by mechanism/lang:", JSON.stringify(links))
  const facts = db.prepare(`SELECT mechanism, role, count(*) c FROM brain_bridge_fact WHERE project_id=? GROUP BY 1,2 ORDER BY c DESC`).all(PID) as any[]
  console.log("facts by mechanism/role:", JSON.stringify(facts))
  const langs = db.prepare(`SELECT language l, count(*) c FROM brain_file WHERE project_id=? GROUP BY 1 ORDER BY c DESC`).all(PID) as any[]
  console.log("languages:", JSON.stringify(langs))
  const contra = (db.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND COALESCE(is_cross_language,0)=0 AND bridge_mechanism IS NOT NULL`).get(PID) as any).c
  console.log("contradictory flag0+mechanism rows (before evidence pass on work copy):", contra)
  db.close()
  rmSync(work, { recursive: true, force: true })

  // 2. Fixture: index + report every mechanism with fact counts
  const fwork = mkdtempSync(join(tmpdir(), "bb-xl5-fix-"))
  const fdata = join(fwork, ".bbdata"); const fproj = join(fwork, "proj")
  mkdirSync(fdata, { recursive: true }); cpSync(FIXTURE, fproj, { recursive: true })
  execFileSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "src/cli/index.ts"), "index", fproj, "--force"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, BB_DATA_DIR: fdata, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" }, stdio: ["ignore", "pipe", "pipe"], timeout: 300_000 })
  const fpid = readdirSync(join(fdata, "projects"))[0]!
  const fdb = new Database(join(fdata, "projects", fpid, "brain.db"), { readonly: true })
  console.log("\n== bridge-contract fixture: per-mechanism ==")
  console.log("facts:", JSON.stringify(fdb.prepare(`SELECT mechanism, role, count(*) c FROM brain_bridge_fact GROUP BY 1,2 ORDER BY 1,2`).all()))
  console.log("links:", JSON.stringify(fdb.prepare(`SELECT mechanism, define_language dl, request_language rl, cardinality card, count(*) c FROM brain_bridge_link GROUP BY 1,2,3,4 ORDER BY 1,2`).all()))
  console.log("xl rows:", JSON.stringify(fdb.prepare(`SELECT bridge_mechanism bm, is_cross_language ic, count(*) c FROM brain_relationship WHERE is_cross_language=1 OR bridge_mechanism IS NOT NULL GROUP BY 1,2`).all()))
  console.log("contradictory flag0+mechanism:", (fdb.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE COALESCE(is_cross_language,0)=0 AND bridge_mechanism IS NOT NULL`).get() as any).c)
  const sameFam = fdb.prepare(`SELECT l.mechanism, l.define_language dl, l.request_language rl FROM brain_bridge_link l WHERE COALESCE(l.define_language,'') = COALESCE(l.request_language,'')`).all()
  console.log("same-family links:", JSON.stringify(sameFam))
  const dangling = fdb.prepare(`SELECT l.id FROM brain_bridge_link l WHERE NOT EXISTS (SELECT 1 FROM brain_bridge_fact f WHERE f.id=l.define_fact_id) OR NOT EXISTS (SELECT 1 FROM brain_bridge_fact f WHERE f.id=l.request_fact_id)`).all()
  console.log("dangling links:", dangling.length)
  fdb.close()
  rmSync(fwork, { recursive: true, force: true })
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
