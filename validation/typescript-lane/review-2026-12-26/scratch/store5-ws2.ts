import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { resolveThroughStarSources } from "../../../../src/ast/binding-resolution"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
for (const [dir, names] of [
  ["internal/build-utils/src/index.ts", ["execCommand", "errorAndExit", "ensureDir", "writeJson", "getWorkspacePackages", "docsDirName"]],
  ["packages/locale/lang/en.ts", ["English"]],
] as Array<[string, string[]]>) {
  const fid = index.fileIdByPath.get(dir)
  console.log(dir, "fid:", !!fid, "stars:", JSON.stringify(fid ? index.starsByFile.get(fid) : null), "surface:", JSON.stringify(fid ? [...(index.exportsByFile.get(fid) ?? [])] : null), "defaults:", JSON.stringify(fid ? index.defaultExportSymbols?.get(fid) : null))
  if (!fid) continue
  for (const n of names) {
    console.log("  ", n, "via star:", JSON.stringify(resolveThroughStarSources(index, fid, n)), "local:", JSON.stringify(index.symbolsByFile.get(fid)?.get(n)))
  }
}
const en = index.fileIdByPath.get("packages/locale/lang/en.ts")!
console.log("en defaultExportNames:", JSON.stringify(index.defaultExportNames?.get(en)))
