import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
const fid = index.fileIdByPath.get("packages/locale/index.ts")!
console.log("af clause:", JSON.stringify(index.reexportsByFile.get(fid)?.get("af")))
const afTarget = index.fileIdByPath.get("packages/locale/lang/af.ts")!
console.log("af.ts symbols:", JSON.stringify([...(index.symbolsByFile.get(afTarget)?.keys() ?? [])].slice(0, 10)), "defaults:", JSON.stringify(index.defaultExportSymbols?.get(afTarget)), "names:", JSON.stringify(index.defaultExportNames?.get(afTarget)))
console.log("af.ts exports rows in store:", JSON.stringify(db.prepare(`SELECT target_external, metadata FROM brain_relationship WHERE relationship_type='exports' AND source_external='packages/locale/lang/af.ts'`).all().map((r:any)=>({t:r.target_external, m:String(r.metadata).slice(0,120)}))))
db.close()
