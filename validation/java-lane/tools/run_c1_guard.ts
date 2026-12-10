/** Run ONE guard module against a store COPY and print its receipt. */
import Database from "better-sqlite3"
import { applyJavaUntypedReceiverRefusal } from "../../../src/ast/java-untyped-receiver-refusal"

const dbPath = process.argv[2]
const projectId = process.argv[3]
const db = new Database(dbPath)
const t0 = Date.now()
const res = applyJavaUntypedReceiverRefusal(db, projectId)
db.close()
console.log(JSON.stringify({ ...res, ms: Date.now() - t0 }, null, 1))
