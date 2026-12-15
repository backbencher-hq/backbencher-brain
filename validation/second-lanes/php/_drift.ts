import Database from "better-sqlite3"
import { unregisteredPolicySql } from "../../../src/ast/binding-policy-taxonomy"
const db = new Database(process.argv[2]!, { readonly: true })
const rows = db.prepare(`SELECT json_extract(r.metadata,'$.bindingPolicy') p, count(*) n FROM brain_relationship r
  WHERE ${unregisteredPolicySql()} GROUP BY 1 ORDER BY 2 DESC`).all() as any[]
console.log(rows.length === 0 ? "POLICY DRIFT: none — every bindingPolicy in the store is registered"
  : "POLICY DRIFT: " + rows.map((r) => `${r.p} ${r.n}`).join(" · "))
db.close()
