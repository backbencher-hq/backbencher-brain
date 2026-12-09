// Answer quality vs rg, with the TWO populations separated so a low ratio is
// attributed to its real cause:
//   (a) single-copy scope  -> the union over all copies of the name
//   (b) engine resolution  -> even the union is short of what grep sees
import { execSync } from "node:child_process"
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { bbProjectsDir } = await import(path.join(ROOT, "src/util/bb-data-dir.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const Database = (await import(path.join(ROOT, "node_modules/better-sqlite3/lib/index.js"))).default
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const db = new Database(path.join(bbProjectsDir(), pid, "brain.db"), { readonly: true, fileMustExist: true })
const h = (createToolHandlers() as any).bb_impact
const KINDS = ["calls","instantiates","extends","implements"], K = KINDS.map(()=>"?").join(",")
for (const sym of process.argv.slice(2).length ? process.argv.slice(2) : ["formatAmount","WalletResult","createSession","markRead","joinSession"]) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  if (r.isError) { console.log(sym, "REFUSED"); continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const union = (db.prepare(
    `WITH c AS (SELECT id FROM brain_symbol WHERE project_id=? AND name=?),
          d AS (SELECT DISTINCT r.source_symbol_id s FROM c JOIN brain_relationship r ON r.target_symbol_id=c.id
                WHERE r.relationship_type IN (${K}))
     SELECT COUNT(*) n FROM d WHERE s IS NOT NULL`).get(pid, sym, ...KINDS) as any).n
  const callSites = Number(execSync(`rg -o --no-messages '\\b${sym}\\s*[(<]' -g '*.dart' -g '*.js' -g '*.ts' ${proj} 2>/dev/null | wc -l`, { encoding: "utf8" }).trim())
  const answered = j.summary.directCount ?? 0
  console.log(JSON.stringify({
    sym, copies: j.data.rootMatch?.nameMatches, answeredDirect: answered,
    unionAcrossCopies: union, rg_callSites: callSites,
    // What the SINGLE-COPY scope costs, and what is left after restoring it:
    lostToSingleCopyScope: Math.max(0, union - answered),
    coveredByUnionVsGrep: callSites > 0 ? +(union / callSites).toFixed(2) : null,
    note: "answeredDirect counts dependent SYMBOLS of one copy; unionAcrossCopies counts symbols over ALL copies; rg counts call SITES including declarations.",
  }))
}
db.close()
