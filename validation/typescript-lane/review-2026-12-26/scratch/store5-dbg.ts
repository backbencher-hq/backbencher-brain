import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { bindingCandidateFiles, resolveThroughStarSources } from "../../../../src/ast/binding-resolution"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const { index } = buildBindingIndex(db, pid)
const importer = index.fileIdByPath.get("docs/.vitepress/config/plugins.ts") ?? index.fileIdByPath.get([...index.fileIdByPath.keys()].find(k => k.includes("plugins.ts")) ?? "")!
console.log("constants candidates for importer:", JSON.stringify(bindingCandidateFiles(index, importer, "@element-plus/constants")))
const cidx = index.fileIdByPath.get("packages/constants/index.ts")!
console.log("constants stars:", JSON.stringify(index.starsByFile.get(cidx)))
console.log("WEEK_DAYS via star:", JSON.stringify(resolveThroughStarSources(index, cidx, "WEEK_DAYS")))
console.log("build-utils candidates:", JSON.stringify(bindingCandidateFiles(index, importer, "@element-plus/build-utils")))
