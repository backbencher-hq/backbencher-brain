// FALSIFIER for PB-FEATURE applied at the RESOLVER (R7 + R4's refutation arm).
//
// The analyzer CANNOT make this claim — it sees one file and no corpus. A first attempt put the flag in
// the analyzer and the protoc-free oracle caught it declaring 9 in-corpus files external. This pass runs
// against the store, so "the specifier names no admitted file" is a FACT, and it is re-checked on every run.
//
// exit 0 = all pass · exit 1 = a check failed
import Database from "better-sqlite3"
import { applyProtobufFeatureImports, PROTOBUF_EXTERNAL_POLICY } from "../../../src/ast/protobuf-external-declaration"

const db = new Database(":memory:")
db.exec(`
  CREATE TABLE brain_file (project_id TEXT, relative_path TEXT);
  CREATE TABLE brain_relationship (id TEXT, project_id TEXT, relationship_type TEXT,
    target_symbol_id TEXT, target_external TEXT, metadata TEXT);
`)
const P = "proj"
db.prepare("INSERT INTO brain_file VALUES (?,?)").run(P, "src/google/protobuf/cpp_features.proto")

const ins = db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?)")
// 1. feature import naming a file the corpus LACKS -> external
ins.run("r1", P, "imports", null, "google/protobuf/java_features.proto", JSON.stringify({ isFeatureImport: true }))
// 2. feature import naming a file the corpus HAS -> MUST be refuted (the bug my first attempt shipped)
ins.run("r2", P, "imports", null, "google/protobuf/cpp_features.proto", JSON.stringify({ isFeatureImport: true }))
// 3. a NON-feature import -> untouched by this pass
ins.run("r3", P, "imports", null, "missing/nowhere.proto", JSON.stringify({}))
// 4. already bound -> untouched
ins.run("r4", P, "imports", "sym", "google/protobuf/java_features.proto", JSON.stringify({ isFeatureImport: true }))

const out = applyProtobufFeatureImports(db, P)
const pol = (id: string) =>
  JSON.parse((db.prepare("SELECT metadata FROM brain_relationship WHERE id=?").get(id) as any).metadata ?? "{}").bindingPolicy

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

check("1 an unresolvable feature import becomes external", pol("r1") === PROTOBUF_EXTERNAL_POLICY, String(pol("r1")))
check("2 REFUTATION ARM — an IN-CORPUS feature import is declined", pol("r2") === undefined, String(pol("r2")))
check("3 a non-feature import is untouched", pol("r3") === undefined, String(pol("r3")))
check("4 a bound row is untouched", pol("r4") === undefined, String(pol("r4")))
check("5 the refuted count is reported", out.refuted === 1, JSON.stringify(out))

const second = applyProtobufFeatureImports(db, P)
check("6 idempotent — a second run promotes nothing", second.promoted === 0, JSON.stringify(second))

console.log(failed === 0 ? "\nPASS (6/6)" : `\nFAIL (${failed}/6)`)
process.exit(failed === 0 ? 0 : 1)
