// The tool collapses 9 cascade repeats. Is sessionError lost to the depth cap,
// the node budget, the cascade dedupe, or something else? Test each lever.
import { join } from "node:path"
const ROOT = process.cwd()
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_DATA_DIR = ROOT + "/.bbdata-readonly"
const { computeImpact } = await import(join(ROOT, "src/lsp/impact"))
const { BrainDatabase } = await import(join(ROOT, "src/brain/database"))
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const raw: any = await BrainDatabase.getRawInstance(P as any, { readonly: true })
const SESS = `${P}:modules/ui/ui/main.js:sessionError:3065`
for (const kinds of [["calls","instantiates","extends","implements"], ["calls"], ["uses"]]) {
  const r: any = await computeImpact(raw, P, "get", {}, undefined, { relationshipTypes: kinds })
  const has = r.impact.some((d: any) => d.id === SESS)
  console.log(`kinds=${kinds.join('+').padEnd(34)} shown=${r.shownCount} total=${r.totalCountIfKnown} sessionError=${has}`)
}
// Is sessionError reachable at ALL as a `get` dependent under the default rule?
const row = raw.prepare("SELECT relationship_type, target_symbol_id FROM brain_relationship WHERE project_id=? AND source_symbol_id=? AND target_symbol_id IS NOT NULL").all(P, SESS) as any[]
console.log('sessionError outgoing rows to stored symbols:', row.map((x:any)=>x.relationship_type+'->'+x.target_symbol_id.split(':').slice(1).join(':')))
