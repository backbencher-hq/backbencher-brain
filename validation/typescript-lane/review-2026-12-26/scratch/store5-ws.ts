import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { loadWorkspacePackages } from "../../../../src/ast/workspace-packages"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index, stats } = buildBindingIndex(db, pid)
console.log("workspacePackages:", index.workspacePackages?.size)
console.log(JSON.stringify([...(index.workspacePackages ?? [])].filter(([k]) => k.includes("element-plus") || k.includes("build"))))
const ws = loadWorkspacePackages("/home/ishaq2321/bb_tests/repositories/element-plus")
console.log("loadWorkspacePackages:", ws.length, JSON.stringify(ws.slice(0, 20)))
