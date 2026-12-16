import Database from "better-sqlite3"
import { applySwiftRound12Scope } from "../../src/ast/swift-module-scope-r12"
const path = process.argv[2]
const raw: any = new Database(path)
const db: any = Object.assign(raw, { run: (s: string, ...p: any[]) => raw.prepare(s).run(...p) })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const o1 = applySwiftRound12Scope(db, pid)
console.log("RUN1", JSON.stringify(o1))
const o2 = applySwiftRound12Scope(db, pid)
console.log("RUN2", JSON.stringify(o2))
db.close()
