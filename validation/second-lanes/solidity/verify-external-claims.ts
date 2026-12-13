// FALSIFIER for S2-13 (R7). The pass must:
//   1. promote a row whose claim names no admitted file,
//   2. REFUTE (decline) a row whose claim DOES name an admitted file   <- the anti-laundering arm,
//   3. leave a row that already has a policy untouched,
//   4. be idempotent (a second run promotes nothing).
//
// exit 0 = all pass · exit 1 = a check failed
import Database from "better-sqlite3"
import { applySoliditySourcePathClaims, SOLIDITY_EXTERNAL_POLICY } from "../../../src/ast/solidity-external-declaration"

const db = new Database(":memory:")
db.exec(`
  CREATE TABLE brain_file (project_id TEXT, relative_path TEXT);
  CREATE TABLE brain_relationship (
    id TEXT, project_id TEXT, relationship_type TEXT, target_symbol_id TEXT, metadata TEXT);
`)
const P = "proj"
db.prepare(`INSERT INTO brain_file VALUES (?,?)`).run(P, "src/Real.sol")

const ins = db.prepare(`INSERT INTO brain_relationship VALUES (?,?,?,?,?)`)
// 1. claim naming a file that does NOT exist -> external
ins.run("r1", P, "imports", null, JSON.stringify({ sourcePathClaim: ["../patched/Missing.sol"] }))
// 2. claim naming a file that DOES exist -> MUST be refuted
ins.run("r2", P, "imports", null, JSON.stringify({ sourcePathClaim: ["src/Real.sol"] }))
// 3. already decided -> untouched
ins.run("r3", P, "imports", null, JSON.stringify({ sourcePathClaim: ["../x.sol"], bindingPolicy: "refused-x" }))
// 4. bound row -> untouched
ins.run("r4", P, "imports", "sym1", JSON.stringify({ sourcePathClaim: ["../x.sol"] }))

const out = applySoliditySourcePathClaims(db, P)
const pol = (id: string) =>
  JSON.parse((db.prepare(`SELECT metadata FROM brain_relationship WHERE id=?`).get(id) as any).metadata ?? "{}").bindingPolicy

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}
check("1 a claim naming no admitted file is promoted to external", pol("r1") === SOLIDITY_EXTERNAL_POLICY, String(pol("r1")))
check("2 a claim naming an ADMITTED file is REFUTED", pol("r2") === undefined, `policy=${pol("r2")}`)
check("3 a row with an existing policy is untouched", pol("r3") === "refused-x", String(pol("r3")))
check("4 a bound row is untouched", pol("r4") === undefined, `policy=${pol("r4")}`)
check("5 refuted count is reported", out.refuted === 1, JSON.stringify({ promoted: out.promoted, refuted: out.refuted }))

// idempotence
const second = applySoliditySourcePathClaims(db, P)
check("6 a second run promotes nothing", second.promoted === 0, JSON.stringify(second))

console.log(failed === 0 ? "\nPASS (6/6)" : `\nFAIL (${failed}/6)`)
process.exit(failed === 0 ? 0 : 1)
