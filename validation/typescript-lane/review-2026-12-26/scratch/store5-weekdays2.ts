import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { planBindingResolutions } from "../../../../src/ast/binding-resolution"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
const fid = index.fileIdByPath.get("packages/components/calendar/src/use-date-table.ts")!
console.log("constants bindings:", JSON.stringify((index.importsByFile.get(fid) ?? []).filter((b: any) => b.module.includes("constants"))))
console.log("bindings by local WEEK_DAYS:", JSON.stringify((index.importsByFile.get(fid) ?? []).filter((b: any) => b.local === "WEEK_DAYS")))
for (const [ce, leaf] of [["WEEK_DAYS", "WEEK_DAYS"], ["WEEK_DAYS.map", "WEEK_DAYS"], ["WEEK_DAYS", "map"]] as Array<[string, string]>) {
  const plan = planBindingResolutions([{ id: "t1", type: "calls", target_external: leaf, sourceFileId: fid, calleeExpression: ce } as any], index)
  console.log(ce, "| leaf", leaf, "->", JSON.stringify(plan))
}
db.close()
