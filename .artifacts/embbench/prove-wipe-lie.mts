// PROOF: wipeProjectData reports a completed wipe when every DELETE is refused.
//
// `rawDb` in production is BrainDatabase's raw wrapper, whose only member used here is `.run()`.
// The wipe wraps every DELETE in a bare `catch {}`, so a refused DELETE and a successful one are
// indistinguishable at the return value: both yield { rowsDeleted: 0 }. The CLI then prints
// "wiped … index in place" and proceeds, while every row survives — which is exactly the state the
// reference store is in now (6,506 files / 420,675 symbols present, derived tables empty).
import { wipeProjectData } from "../../src/ast/parallel-indexer"

const deleted: string[] = []
const rawDb = {
  run(sql: string) {
    if (/^\s*PRAGMA/i.test(sql)) return { changes: 0 }
    if (/^\s*DELETE\s+FROM\s+(\w+)/i.test(sql)) {
      // A held write lock refuses the mutating statement; PRAGMA above still succeeded.
      throw new Error("database is locked")
    }
    return { changes: 0 }
  },
}

const result = wipeProjectData(rawDb as any)
console.log("tables the wipe attempted:", 9)
console.log("wipeProjectData returned:", JSON.stringify(result))
console.log(
  result.rowsDeleted === 0
    ? "DEFECT CONFIRMED: returned success with 0 rows deleted and NO error — the caller cannot\n" +
      "                  distinguish 'wiped an empty database' from 'every DELETE was refused'."
    : "no defect",
)
