import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { planBindingResolutions, resolveThroughStarSources } from "../../../../src/ast/binding-resolution"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
// Show the index state for packages/constants and the row's file
const fid = index.fileIdByPath.get("packages/components/calendar/src/use-date-table.ts")!
console.log("row's fileId:", fid)
const row: any = db.prepare(`SELECT r.id, r.target_external te, r.metadata md FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id WHERE r.project_id=? AND r.target_external='map' AND json_extract(r.metadata,'$.importedBinding.specifier')='@element-plus/constants' LIMIT 1`).get(pid)
console.log("row:", JSON.stringify(row?.id), JSON.stringify(JSON.parse(row?.md ?? "{}").calleeExpression))
const plan = planBindingResolutions([{ id: row.id, type: "calls", target_external: row.te, sourceFileId: fid, calleeExpression: JSON.parse(row.md).calleeExpression } as any], index)
console.log("plan:", JSON.stringify(plan))
db.close()
