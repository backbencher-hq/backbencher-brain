// Mutate ONE stored row's ruleset stamp to a fake older value, so the handler's
// declaration must notice. Used to prove the SEC-009 line can fail.
import { BrainDatabase } from "../../../../src/brain/database"
const pid = process.argv[2]!
const raw: any = await BrainDatabase.getRawInstance(pid, { readonly: false })
const row = raw.prepare("SELECT id, evidence FROM brain_security_flow WHERE project_id=? LIMIT 1").get(pid) as any
if (!row) { console.error("no rows"); process.exit(2) }
const ev = JSON.parse(row.evidence)
ev.store.ruleset = "m72-rules/v1:deadbeef"
raw.prepare("UPDATE brain_security_flow SET evidence=? WHERE id=?").run(JSON.stringify(ev), row.id)
console.log("planted stale stamp on", row.id)
process.exit(0)
