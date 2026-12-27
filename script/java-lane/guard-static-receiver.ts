/**
 * FALSIFIABLE GATE for `applyJavaStaticReceiverRebind`.
 *
 * The in-memory arms are the falsifier: each has a mandated answer, and a disabled, over-broad or
 * over-narrow guard must turn the gate RED rather than pass quietly.
 */
import Database from "better-sqlite3"
import * as mod from "../../src/ast/java-static-receiver-rebind"

const bad: string[] = []
const P = "p"
const LANGS = "java"

function mkdb() {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, owner_symbol_id TEXT, parameters TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
      target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT, metadata TEXT);
  `)
  const f = (id: string, path: string) => db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run(id, P, path, LANGS)
  const s = (id: string, file: string, name: string, kind: string, owner: string | null = null) =>
    db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id) VALUES (?,?,?,?,?,?)")
      .run(id, P, file, name, kind, owner)
  const r = (id: string, src: string, tgt: string | null, callee: string, md: object = {}) =>
    db.prepare("INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,line_number,is_cross_file,metadata) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, P, src, tgt, "calls", 1, 0, JSON.stringify({ javaCallExpression: callee, ...md }))

  // com.example holds Helper (with ONE `create`) and Multi (with TWO `overloads`).
  f("fa", "guava/src/com/example/A.java")
  f("fh", "guava/src/com/example/Helper.java")
  f("fm", "guava/src/com/example/Multi.java")
  f("fw", "guava/src/com/example/Wrong.java")
  s("s_ma", "fa", "a", "method"); s("s_a", "fa", "A", "class")
  s("s_h", "fh", "Helper", "class")
  s("s_h_create", "fh", "create", "method", "s_h")
  s("s_m", "fm", "Multi", "class")
  s("s_m1", "fm", "overloads", "method", "s_m")
  s("s_m2", "fm", "overloads", "method", "s_m")
  s("s_w", "fw", "Wrong", "class")
  s("s_w1", "fw", "create", "method", "s_w")
  s("s_w2", "fw", "overloads", "method", "s_w")
  // a LOCAL VARIABLE named `Helper` (legal Java: `Helper Helper = ...`). A receiver whose spelling
  // is a declared type but which is bound as a local is a VALUE, and only the capitalisation rule
  // keeps a lowercase spelling like `helper` from being read as that type.
  s("s_local_h", "fa", "Helper", "variable")
  // a LOWER-CASE type name — legal Java (`class myHelper {}`). Without the capitalisation rule a
  // receiver `myHelper` would resolve to this type, but a lower-case receiver is overwhelmingly a
  // VALUE and the campaign refuses to guess. This is the arm that makes P1 load-bearing.
  f("flc", "guava/src/com/example/lc.java")
  s("s_lc", "flc", "myHelper", "class")
  s("s_lc_create", "flc", "create", "method", "s_lc")

  // ARM 1 — `Helper.create(...)` bound to Wrong.create. MUST REBIND to s_h_create.
  r("r1", "s_ma", "s_w1", "Helper.create")
  // ARM 2 — `Multi.overloads(...)` bound to Wrong.overloads. Two overloads -> MUST REFUSE, not guess.
  r("r2", "s_ma", "s_w2", "Multi.overloads")
  // ARM 3 — `Helper.create` already bound to Helper.create. MUST be untouched (alreadyCorrect).
  r("r3", "s_ma", "s_h_create", "Helper.create")
  // ARM 4 — lowercase receiver `helper.create()`. A VALUE, not a type. MUST KEEP.
  r("r4", "s_ma", "s_w1", "helper.create")
  // ARM 4b — `helper.create()` where `Helper` IS a declared type in the package. The receiver is
  // lowercase, so it is a value. MUST KEEP: this is the arm that fails if the capitalisation test goes.
  r("r4b", "s_ma", "s_w1", "myHelper.create")
  // ARM 5 — chained receiver `a.b.create()`. Not a type name. MUST KEEP.
  r("r5", "s_ma", "s_w1", "a.b.create")
  // ARM 6 — `Unknown.create()`: receiver names no type. MUST KEEP.
  r("r6", "s_ma", "s_w1", "Unknown.create")
  // ARM 7 — `Helper.missing()`: type exists but declares no such member. MUST KEEP.
  r("r7", "s_ma", "s_w1", "Helper.missing")
  // ARM 8 — a row already carrying a refusal policy. MUST PREFIX-SKIP (guards must not fight).
  r("r8", "s_ma", "s_w1", "Helper.create", { bindingPolicy: "refused-java-static-import-precedence" })

  // ROUND-2 ARITY ARMS: an overload set is arity-decidable from the call's `argumentCount` and
  // the declarations' stored `parameters` (varargs marked). Two same-arity overloads still refuse.
  f("fv", "guava/src/com/example/Var.java")
  s("s_v", "fv", "Var", "class")
  s("s_v1", "fv", "go", "method", "s_v")
  s("s_v2", "fv", "go", "method", "s_v")
  db.prepare("UPDATE brain_symbol SET parameters = ? WHERE id = ?").run(JSON.stringify([{ name: "a", type: "int" }]), "s_v1")
  db.prepare("UPDATE brain_symbol SET parameters = ? WHERE id = ?").run(JSON.stringify([{ name: "a", type: "int" }, { name: "rest", type: "String[]", variadic: true }]), "s_v2")
  // 1-arg call: fixed-arity `go(int)` beats varargs `go(int, String...)` (JLS 15.12.2 phase 1)
  r("r11", "s_ma", "s_w1", "Var.go", { argumentCount: 1 })
  // 3-arg call: only varargs accepts
  r("r12", "s_ma", "s_w1", "Var.go", { argumentCount: 3 })
  // same arity, different types: `helper.create(String)` vs `helper.create(int)` — MUST REFUSE
  f("fr", "guava/src/com/example/Real.java")
  s("s_r", "fr", "Real", "class")
  s("s_r1", "fr", "make", "method", "s_r")
  s("s_r2", "fr", "make", "method", "s_r")
  db.prepare("UPDATE brain_symbol SET parameters = ? WHERE id = ?").run(JSON.stringify([{ name: "a", type: "String" }]), "s_r1")
  db.prepare("UPDATE brain_symbol SET parameters = ? WHERE id = ?").run(JSON.stringify([{ name: "a", type: "int" }]), "s_r2")
  r("r13", "s_ma", "s_w1", "Real.make", { argumentCount: 1 })
  return db
}

const targetOf = (db: any, id: string): string | null =>
  (db.prepare("SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?").get(id) as any)?.t ?? null

// ARM 9 — REACTOR SCOPE. The same package/name declared in BOTH reactors must resolve to the one in
// the SOURCE's reactor, not become ambiguous. This is the condition that takes the population from
// 20 to 3,975, so it must be pinned.
function reactorDb() {
  const db = mkdb()
  db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run("fa2", P, "android/guava/src/com/example/A2.java", LANGS)
  db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run("fh2", P, "android/guava/src/com/example/Helper.java", LANGS)
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id) VALUES (?,?,?,?,?,?)")
    .run("s_a2", P, "fa2", "A2", "class", null)
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id) VALUES (?,?,?,?,?,?)")
    .run("s_h2", P, "fh2", "Helper", "class", null)
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id) VALUES (?,?,?,?,?,?)")
    .run("s_h2_create", P, "fh2", "create", "method", "s_h2")
  // android-side: A2 calls Helper.create -> must bind to the ANDROID Helper.
  db.prepare("INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,line_number,is_cross_file,metadata) VALUES (?,?,?,?,?,?,?,?)")
    .run("r9", P, "s_a2", "s_w1", "calls", 1, 0, JSON.stringify({ javaCallExpression: "Helper.create" }))
  return db
}

const db = mkdb()
const g = mod.applyJavaStaticReceiverRebind(db, P)

if (targetOf(db, "r1") !== "s_h_create") bad.push(`ARM 1: rebind did not land (got ${targetOf(db, "r1")})`)
if (targetOf(db, "r2") !== null) bad.push("ARM 2: bound an overload set — a class name picks no overload")
if (targetOf(db, "r3") !== "s_h_create") bad.push("ARM 3: touched a correct binding")
if (targetOf(db, "r4") !== "s_w1") bad.push("ARM 4: a lowercase (value) receiver was treated as a type")
if (targetOf(db, "r4b") !== "s_w1") bad.push("ARM 4b: a lowercase receiver matching a declared type name was treated as that type")
if (targetOf(db, "r5") !== "s_w1") bad.push("ARM 5: a chained receiver was treated as a type name")
if (targetOf(db, "r6") !== "s_w1") bad.push("ARM 6: an unknown receiver type was acted on")
if (targetOf(db, "r7") !== "s_w1") bad.push("ARM 7: a type that declares no such member was acted on")
if (targetOf(db, "r8") !== "s_w1") bad.push("ARM 8: a row already carrying a refusal policy was touched")
if (g.bound !== 3) bad.push(`expected 3 bound (ARM 1 + ARM 11 + ARM 12), got ${g.bound}`)
if (g.refusedOverloads !== 2) bad.push(`expected 2 overload refusals (ARM 2 + same-arity ARM 13), got ${g.refusedOverloads}`)
// ROUND-2 arity arms
if (targetOf(db, "r11") !== "s_v1") bad.push(`ARM 11: 1-arg call must pick fixed-arity go(int) (got ${targetOf(db, "r11")})`)
if (targetOf(db, "r12") !== "s_v2") bad.push(`ARM 12: 3-arg call must pick varargs (got ${targetOf(db, "r12")})`)
if (targetOf(db, "r13") !== null) bad.push("ARM 13: same-arity overloads must remain refused")

// ARM 10 — IDEMPOTENCE.
const g2 = mod.applyJavaStaticReceiverRebind(db, P)
if (g2.bound !== 0) bad.push(`ARM 10: not idempotent (${g2.bound} rebinds on re-run)`)

// ARM 9 assertion.
const dbr = reactorDb()
mod.applyJavaStaticReceiverRebind(dbr, P)
if (targetOf(dbr, "r9") !== "s_h2_create")
  bad.push(`ARM 9: reactor-scoped lookup failed (got ${targetOf(dbr, "r9")}, want s_h2_create)`)

if (bad.length > 0) {
  console.log("RED:")
  for (const b of bad) console.log("  " + b)
  process.exit(1)
}
console.log(`green: scanned=${g.scanned} bound=${g.bound} refusedOverloads=${g.refusedOverloads} notAType=${g.receiverNotAType} ambiguous=${g.receiverAmbiguous} already=${g.alreadyCorrect}`)
