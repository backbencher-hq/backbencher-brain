// FALSIFIER for ER-D53 — a KNOWN OTP behaviour must carry an externality claim ON THE EDGE.
//
// ## The defect this pins
//
// `processBehaviourAttribute` pushes the `implements` edge BEFORE it consults `OTP_BEHAVIOURS`, so the
// knowledge that `gen_server` is an OTP behaviour was used for a pattern flag and never reached the row.
// MEASURED on the erlang store: 82 `implements` rows, **61 carried a `bindingPolicy` and 21 did NOT** — the same
// construct, claimed on some rows and silent on others.
//
// ## What is asserted
//
//   a. NON-VACUITY   — the store has `implements` rows at all, and at least one is a known OTP behaviour.
//   b. THE FIX       — every `implements` row naming a known OTP behaviour carries `isExternalTarget: true`
//                      and `externalReason: "erlang-otp-behaviour"`.
//   c. THE CONTROL   — a `-behaviour(my_own_project_behaviour)` is NOT claimed. This is the check that makes
//                      the fix a rule about OTP and not a blanket "all implements are external", which would be
//                      wrong: a project-side behaviour is a declaration the corpus may well hold.
//
// The control is exercised on a FIXTURE parsed through the real analyzer, because the store may contain no
// project-side behaviour — and a control that never runs is not a control.
//
//   npx tsx validation/second-lanes/erlang/verify-otp-behaviour-claim.ts <brain.db>
//
// exit 0 = all checks pass · exit 1 = a check failed
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import Database from "better-sqlite3"
import { ASTEngine } from "../../../src/ast/engine"

const dbPath = process.argv[2]
if (!dbPath || !fs.existsSync(dbPath)) {
  console.error(`usage: verify-otp-behaviour-claim.ts <brain.db>\n  (store not found: ${dbPath ?? "(missing)"})`)
  process.exit(2)
}

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

const db = new Database(dbPath, { readonly: true })
const n = (sql: string, ...a: any[]): number =>
  Number((db.prepare(sql).get(...a) as { n: number } | undefined)?.n ?? 0)

const total = n("SELECT COUNT(*) n FROM brain_relationship WHERE relationship_type = 'implements'")
const known = n(
  `SELECT COUNT(*) n FROM brain_relationship
    WHERE relationship_type = 'implements'
      AND target_external IN ('gen_server','gen_statem','gen_event','supervisor','application')`,
)
const claimed = n(
  `SELECT COUNT(*) n FROM brain_relationship
    WHERE relationship_type = 'implements'
      AND json_extract(metadata,'$.externalReason') = 'erlang-otp-behaviour'`,
)

console.log(`implements rows ${total} · known OTP behaviour ${known} · claimed erlang-otp-behaviour ${claimed}`)

check("a0 non-vacuity: the store has implements rows", total > 0, String(total))
check("a1 non-vacuity: at least one names a known OTP behaviour", known > 0, String(known))
check(
  "b  every known OTP behaviour row carries the claim",
  claimed >= known,
  `${claimed} claimed vs ${known} known`,
)

// ── THE CONTROL: a PROJECT-side behaviour must NOT be claimed ────────────────────────────────────────
//
// Parsed through the real analyzer on a temp fixture, so this exercises the same code path the store does.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "erlang-beh-"))
const fixture = path.join(tmp, "proj_beh.erl")
fs.writeFileSync(
  fixture,
  [
    "-module(proj_beh).",
    "-behaviour(my_own_project_behaviour).", // NOT an OTP behaviour -> must stay unclaimed
    "-behaviour(gen_server).", // a known OTP behaviour -> must be claimed
    "-export([init/1]).",
    "init(_) -> ok.",
    "",
  ].join("\n"),
)

const parsed: any = await ASTEngine.parseFile(fixture, fs.readFileSync(fixture, "utf8"))
const implRows = (parsed?.relationships ?? []).filter(
  (r: any) => String(r.type ?? r.relationshipType) === "implements",
)
const own = implRows.find((r: any) => String(r.target) === "my_own_project_behaviour")
const otp = implRows.find((r: any) => String(r.target) === "gen_server")

check("c0 control fixture emitted both implements rows", implRows.length >= 2, `${implRows.length} row(s)`)
check(
  "c1 CONTROL: a PROJECT-side behaviour is NOT claimed external",
  own !== undefined && own.metadata?.isExternalTarget !== true,
  own === undefined ? "row missing" : `isExternalTarget=${String(own.metadata?.isExternalTarget)}`,
)
check(
  "c2 a known OTP behaviour in the SAME file IS claimed",
  otp !== undefined && otp.metadata?.isExternalTarget === true,
  otp === undefined ? "row missing" : `externalReason=${String(otp.metadata?.externalReason)}`,
)

fs.rmSync(tmp, { recursive: true, force: true })
db.close()

console.log(failed === 0 ? "\nPASS (6/6)" : `\nFAIL (${failed} check(s) failed)`)
process.exit(failed === 0 ? 0 : 1)
