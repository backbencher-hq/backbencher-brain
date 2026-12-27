/**
 * FALSIFIABLE GATE for `applyJavaStaticCrossFileReceiverRebind` (java cause C5).
 *
 * Every arm has a mandated answer. A disabled, over-broad or over-narrow guard must turn the gate
 * RED; a gate that cannot go red proves nothing. The RED run is produced by mutating the module
 * (see `validation/java-lane/tools/c5_falsify_mutants.py`) and re-running this file.
 *
 * The fixtures encode the four ways this guard is likely to be WRONG:
 *   ARM 3   the bound file DOES declare the receiver type -> must KEEP (this is the 1,121-row
 *           correct population; firing here is the 80%-destruction failure)
 *   ARM 5   a legitimate INHERITED static (`B.m()` where `A` declares `m`) -> must KEEP (JLS 8.4.8)
 *   ARM 6   the import resolves but the type declares several overloads -> must REFUSE, not guess
 *   ARM 9   the same type in BOTH reactors -> must resolve to the SOURCE's reactor
 */
import Database from "better-sqlite3"
import * as mod from "../../src/ast/java-static-cross-file-receiver"

const bad: string[] = []
const P = "p"
const LANGS = "java"

function mkdb() {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT,
      symbol_type TEXT, owner_symbol_id TEXT, qualified_name TEXT, parameters TEXT);
    CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
      target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER,
      is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT, metadata TEXT);
  `)
  const f = (id: string, path: string) =>
    db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run(id, P, path, LANGS)
  const s = (id: string, file: string, name: string, kind: string, owner: string | null = null,
             qn: string | null = null) =>
    db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id,qualified_name) VALUES (?,?,?,?,?,?,?)")
      .run(id, P, file, name, kind, owner, qn)
  const im = (id: string, file: string, path: string) =>
    db.prepare("INSERT INTO brain_import VALUES (?,?,?,?)").run(id, P, file, path)
  const r = (id: string, src: string, tgt: string | null, callee: string, md: object = {}) =>
    db.prepare("INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,line_number,is_cross_file,metadata) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, P, src, tgt, "calls", 1, 0, JSON.stringify({ javaCallExpression: callee, ...md }))
  const rel = (id: string, a: string, b: string, kind: string) =>
    db.prepare("INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,line_number,is_cross_file,metadata) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, P, a, b, kind, 1, 0, "{}")

  // ---- com.example.helper: Helper (one `create`), Multi (two `overloads`), Base/Sub for inheritance
  f("fa", "guava/src/com/example/A.java")
  f("fh", "guava/src/com/example/helper/Helper.java")
  f("fm", "guava/src/com/example/helper/Multi.java")
  f("fw", "guava-gwt/src-super/com/example/helper/Wrong.java")
  s("s_a", "fa", "A", "class", null, "com.example.A")
  s("s_ma", "fa", "run", "method", "s_a", "com.example.A.run")
  s("s_h", "fh", "Helper", "class", null, "com.example.helper.Helper")
  s("s_h_create", "fh", "create", "method", "s_h", "com.example.helper.Helper.create")
  s("s_m", "fm", "Multi", "class", null, "com.example.helper.Multi")
  s("s_m_1", "fm", "overloads", "method", "s_m", "com.example.helper.Multi.overloads")
  s("s_m_2", "fm", "overloads", "method", "s_m", "com.example.helper.Multi.overloads")
  // the wrong target file: declares `create` but NO type named Helper / Multi
  s("s_w", "fw", "Wrong", "class", null, "com.example.helper.Wrong")
  s("s_w_create", "fw", "create", "method", "s_w", "com.example.helper.Wrong.create")
  s("s_w_over", "fw", "overloads", "method", "s_w", "com.example.helper.Wrong.overloads")

  // imports on A: Helper and Multi are in a DIFFERENT package, reached by single-type import.
  im("i1", "fa", "com.example.helper.Helper")
  im("i2", "fa", "com.example.helper.Multi")

  // ARM 1 — `Helper.create()` bound to Wrong.create. MUST REBIND to s_h_create.
  r("r1", "s_ma", "s_w_create", "Helper.create")
  // ARM 2 — `Helper.create()` in a source file whose import we do NOT have. MUST KEEP.
  f("fb", "guava/src/com/example/B.java")
  s("s_b", "fb", "B", "class", null, "com.example.B")
  s("s_mb", "fb", "run", "method", "s_b", "com.example.B.run")
  r("r2", "s_mb", "s_w_create", "Helper.create")
  // ARM 3 — `Helper.create()` where the bound file DOES declare Helper. MUST KEEP (correct binding).
  f("fh_ok", "guava/src/com/example/ok/Helper.java")
  s("s_h_ok", "fh_ok", "Helper", "class", null, "com.example.ok.Helper")
  s("s_h_ok_create", "fh_ok", "create", "method", "s_h_ok", "com.example.ok.Helper.create")
  r("r3", "s_ma", "s_h_ok_create", "Helper.create")
  // ARM 4 — lowercase receiver `helper.create()`. A VALUE. MUST KEEP.
  r("r4", "s_ma", "s_w_create", "helper.create")
  // ARM 5 — inherited static: `Sub.make()` where Base declares `make`, bound to Base.make. MUST KEEP.
  f("fbase", "guava/src/com/example/inh/Base.java")
  f("fsub", "guava/src/com/example/inh/Sub.java")
  s("s_base", "fbase", "Base", "class", null, "com.example.inh.Base")
  s("s_base_make", "fbase", "make", "method", "s_base", "com.example.inh.Base.make")
  s("s_sub", "fsub", "Sub", "class", null, "com.example.inh.Sub")
  rel("e1", "s_sub", "s_base", "extends")
  im("i5", "fa", "com.example.inh.Sub")
  r("r5", "s_ma", "s_base_make", "Sub.make")
  // ARM 6 — `Multi.overloads()` : import resolves to one type declaring TWO overloads. MUST REFUSE.
  r("r6", "s_ma", "s_w_over", "Multi.overloads")
  // ARM 7 — `Unknown.create()`: no import for Unknown. MUST KEEP.
  r("r7", "s_ma", "s_w_create", "Unknown.create")
  // ARM 8 — row already carrying a refusal policy. MUST be SKIPPED by the WHERE clause.
  r("r8", "s_ma", "s_w_create", "Helper.create", { bindingPolicy: "refused-java-static-import-precedence" })
  // ARM 10 — chained receiver `a.b.create()`. MUST KEEP.
  r("r10", "s_ma", "s_w_create", "a.b.create")
  return db
}

const targetOf = (db: any, id: string): string | null =>
  (db.prepare("SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?").get(id) as any)?.t ?? null

const db = mkdb()
const g = mod.applyJavaStaticCrossFileReceiverRebind(db, P)

if (targetOf(db, "r1") !== "s_h_create") bad.push(`ARM 1: rebind did not land (got ${targetOf(db, "r1")})`)
if (targetOf(db, "r2") !== "s_w_create") bad.push("ARM 2: acted with no import naming the receiver")
if (targetOf(db, "r3") !== "s_h_ok_create") bad.push("ARM 3: FIRED ON A CORRECT BINDING (the 80% failure)")
if (targetOf(db, "r4") !== "s_w_create") bad.push("ARM 4: a lowercase (value) receiver was treated as a type")
if (targetOf(db, "r5") !== "s_base_make") bad.push("ARM 5: a legitimate INHERITED static was rebraded/refused")
if (targetOf(db, "r6") !== null) bad.push("ARM 6: bound an overload set — a class name picks no overload")
if (targetOf(db, "r7") !== "s_w_create") bad.push("ARM 7: an unresolved receiver was acted on")
if (targetOf(db, "r8") !== "s_w_create") bad.push("ARM 8: a row already carrying a policy was touched")
if (targetOf(db, "r10") !== "s_w_create") bad.push("ARM 10: a chained receiver was treated as a type name")
if (g.bound !== 1) bad.push(`expected 1 bound, got ${g.bound}`)
if (g.refusedOverloads !== 1) bad.push(`expected 1 overload refusal, got ${g.refusedOverloads}`)
if (g.inheritedMember !== 1) bad.push(`expected 1 inherited-member skip, got ${g.inheritedMember}`)
if (g.consistent !== 1) bad.push(`expected 1 already-consistent row, got ${g.consistent}`)

// ARM 11 — IDEMPOTENCE: a second run must find nothing to do.
const g2 = mod.applyJavaStaticCrossFileReceiverRebind(db, P)
if (g2.bound !== 0) bad.push(`ARM 11: not idempotent (${g2.bound} rebinds on re-run)`)
if (g2.refusedOverloads !== 0) bad.push(`ARM 12: not idempotent (${g2.refusedOverloads} refusals on re-run)`)

// ARM 9 — REACTOR SCOPE. Same type in BOTH reactors; must pick the SOURCE's reactor.
function reactorDb() {
  const d = new Database(":memory:")
  d.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT,
      symbol_type TEXT, owner_symbol_id TEXT, qualified_name TEXT, parameters TEXT);
    CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
      target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER,
      is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT, metadata TEXT);
  `)
  const f = (id: string, p: string) => d.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run(id, P, p, LANGS)
  const s = (id: string, file: string, n: string, k: string, o: string | null, q: string | null) =>
    d.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id,qualified_name) VALUES (?,?,?,?,?,?,?)").run(id, P, file, n, k, o, q)
  f("na", "android/guava/src/com/ex/A2.java")
  f("nr", "guava/src/com/ex/R.java")
  f("na_h", "android/guava/src/com/ex/R.java")
  f("nw", "guava-gwt/src-super/com/ex/W.java")
  s("s_na", "na", "A2", "class", null, "com.ex.A2")
  s("s_na_m", "na", "run", "method", "s_na", "com.ex.A2.run")
  s("s_r", "nr", "R", "class", null, "com.ex.R")
  s("s_r_make", "nr", "make", "method", "s_r", "com.ex.R.make")
  s("s_na_rr", "na_h", "R", "class", null, "com.ex.R")
  s("s_na_rr_make", "na_h", "make", "method", "s_na_rr", "com.ex.R.make")
  s("s_w", "nw", "W", "class", null, "com.ex.W")
  s("s_w_make", "nw", "make", "method", "s_w", "com.ex.W.make")
  d.prepare("INSERT INTO brain_import VALUES (?,?,?,?)").run("ni", P, "na", "com.ex.R")
  d.prepare("INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,line_number,is_cross_file,metadata) VALUES (?,?,?,?,?,?,?,?)")
    .run("n1", P, "s_na_m", "s_w_make", "calls", 1, 0, JSON.stringify({ javaCallExpression: "R.make" }))
  return d
}
const dbr = reactorDb()
mod.applyJavaStaticCrossFileReceiverRebind(dbr, P)
if (targetOf(dbr, "n1") !== "s_na_rr_make")
  bad.push(`ARM 9: reactor-scoped resolution failed (got ${targetOf(dbr, "n1")}, want s_na_rr_make)`)

if (bad.length > 0) {
  console.log("RED:")
  for (const b of bad) console.log("  " + b)
  process.exit(1)
}
console.log(
  `green: scanned=${g.scanned} bound=${g.bound} refusedOverloads=${g.refusedOverloads} ` +
  `consistent=${g.consistent} inheritedMember=${g.inheritedMember} unresolved=${g.unresolved} noSuchMember=${g.noSuchMember}`,
)
