/**
 * store-probe.ts — lane-B (java store-side passes) review probe.
 *
 * Builds an in-memory store with the subset of the schema the java store passes read, then
 * invokes each `applyJava*` pass and prints the verdict + resulting rows. Every arm is a
 * review arm (expected vs actual) documented in `lane-B-store-xlang.md`.
 *
 * Usage: bun run validation/java-lane/review-2026-12-26/probes/store-probe.ts
 */
import { Database } from "bun:sqlite"
import * as importGuard from "../../../../src/ast/java-import-guard"
import * as staticRebind from "../../../../src/ast/java-static-receiver-rebind"
import * as crossFile from "../../../../src/ast/java-static-cross-file-receiver"
import * as fvm from "../../../../src/ast/java-field-vs-method-rebind"
import * as external from "../../../../src/ast/java-external-declaration"
import * as overrideRefusal from "../../../../src/ast/override-self-edge-refusal"
import * as superRefusal from "../../../../src/ast/java-super-self-binding-refusal"
import * as untyped from "../../../../src/ast/java-untyped-receiver-refusal"

const P = "p"
const LANGS = "java"

function mkdb() {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT, path TEXT);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT,
      owner_symbol_id TEXT, qualified_name TEXT, super_types TEXT, source_text TEXT, line_start INTEGER, line_end INTEGER);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
      target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER,
      is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT,
      target_external TEXT, metadata TEXT);
    CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT);
  `)
  return db
}

type Db = ReturnType<typeof mkdb>
let seq = 0
const f = (db: Db, id: string, path: string, language = LANGS) =>
  db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run(id, P, path, language, path)
const s = (db: Db, file: string, name: string, kind: string, extra: Record<string, any> = {}) => {
  const id = `s${++seq}`
  db.prepare(`INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id,qualified_name,super_types,source_text,line_start,line_end)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, P, file, name, kind, extra.owner ?? null, extra.qn ?? null,
    extra.supers ? JSON.stringify(extra.supers) : null, extra.text ?? null, extra.line ?? 1, extra.lineEnd ?? 99,
  )
  return id
}
let rseq = 0
const r = (db: Db, src: string | null, tgt: string | null, type: string, md: Record<string, any> = {}, id?: string, line = 1) => {
  const rid = id ?? `r${++rseq}`
  db.prepare(`INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,line_number,is_cross_file,target_external,metadata)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(rid, P, src, tgt, type, line, 0, null, JSON.stringify(md))
  return rid
}
const tgtOf = (db: Db, id: string): string | null =>
  (db.prepare("SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?").get(id) as any)?.t ?? null
const mdOf = (db: Db, id: string): any =>
  JSON.parse(String((db.prepare("SELECT metadata AS m FROM brain_relationship WHERE id = ?").get(id) as any)?.m ?? "{}"))

function check(name: string, expected: any, actual: any) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual)
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`)
  if (!ok) failures++
}
let failures = 0

// ─────────────────────────────────────────────────────────────────────────────
// 1. java-field-vs-method — REBIND_BASIS is NOT a bindingPolicy, so a LATER
//    java pass that selects `bindingPolicy IS NULL` still sees the rebound row.
// ─────────────────────────────────────────────────────────────────────────────
{
  const db = mkdb()
  f(db, "f1", "com/x/A.java")
  const mA = s(db, "f1", "caller", "method")
  const field = s(db, "f1", "delegate", "property", { owner: undefined })
  const method = s(db, "f1", "delegate", "method")
  const wrongA = s(db, "f1", "other", "method")
  // row: calls target is a PROPERTY, same file has ONE method of the same name.
  const rid = r(db, mA, field, "calls", { javaCallExpression: "delegate" })
  const out = fvm.applyJavaFieldVsMethodRebind(db as any, P)
  check("field-vs-method rebinds ambiguous-owner call to the method", { rebound: 1, refusedOverload: 0 }, { rebound: out.rebound, refusedOverload: out.refusedOverload })
  check("field-vs-method rebind target", method, tgtOf(db, rid))
  // JAVA-R-B-016 (review 2026-12-26): REJECTED, not a defect. `bindingPolicy` on a BOUND row
  // is contradiction by the store invariant (`clearPolicyOnBoundRows` strips it); the rebind
  // is idempotent by construction because its population requires a PROPERTY target, which a
  // rebound row no longer has (this arm's target is now the METHOD).
  check("field-vs-method rebind writes NO bindingPolicy (bound rows may not carry one)",
    true, mdOf(db, rid).bindingPolicy === undefined)

  // A later java static-receiver pass may still count the row in its scanned population
  // (`bindingPolicy IS NULL`), but it cannot re-act: the target is already a method owned
  // by its receiver type, so `alreadyCorrect` — no wrong edge.
  db.prepare("UPDATE brain_relationship SET metadata = json_set(metadata,'$.javaCallExpression','A.delegate') WHERE id = ?").run(rid)
  const out2 = staticRebind.applyJavaStaticReceiverRebind(db as any, P)
  check("static-receiver re-scans but does not rebind the field-vs-method row",
    { scanned: 1, bound: 0, refusedOverloads: 0 }, { scanned: out2.scanned, bound: out2.bound, refusedOverloads: out2.refusedOverloads })
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. java-static-receiver-rebind — idempotence claim vs a row it REFUSES
//    (policy written but target cleared). A second run must not re-scan / re-count it.
// ─────────────────────────────────────────────────────────────────────────────
{
  const db = mkdb()
  f(db, "f1", "guava/src/com/example/A.java")
  f(db, "fm", "guava/src/com/example/Multi.java")
  const mA = s(db, "f1", "a", "method")
  s(db, "f1", "A", "class")
  const mMulti = s(db, "fm", "Multi", "class")
  s(db, "fm", "overloads", "method", { owner: mMulti })
  s(db, "fm", "overloads", "method", { owner: mMulti })
  const wrong = s(db, "f1", "wrong", "method")
  const rid = r(db, mA, wrong, "calls", { javaCallExpression: "Multi.overloads" })
  const out = staticRebind.applyJavaStaticReceiverRebind(db as any, P)
  check("static-receiver refuses overload (first run)", 1, out.refusedOverloads)
  check("static-receiver refused row is unbound", null, tgtOf(db, rid))
  const out2 = staticRebind.applyJavaStaticReceiverRebind(db as any, P)
  // Header claims idempotent: "rebound rows no longer match the WHERE clause".
  // Refused rows DO still match on a second run (target NULL check in code is
  // `target_symbol_id IS NOT NULL`, so they are skipped). scanned should be 0.
  check("static-receiver second run is a no-op (scanned/refused)", { scanned: 0, refusedOverloads: 0 }, { scanned: out2.scanned, refusedOverloads: out2.refusedOverloads })
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. java-import-guard — `refusedTarget` / `refusedTargetFile` literals are
//    NEVER substituted with the intended values (SQL has '$refusedTarget' placeholders
//    passed as positional params in the wrong position).
// ─────────────────────────────────────────────────────────────────────────────
{
  const db = mkdb()
  f(db, "f1", "com/example/src/A.java")
  f(db, "ft", "com/example/other/Platform.java")
  const m = s(db, "f1", "caller", "method")
  const t = s(db, "ft", "lenientFormat", "method")
  const rid = r(db, m, t, "calls", { importedFrom: "com.example.base.Strings.lenientFormat" })
  const out = importGuard.applyJavaStaticImportPrecedenceGuard(db as any, P)
  check("import-guard withdraws the contradicting row", 1, out.withdrawn)
  const md = mdOf(db, rid)
  check("import-guard metadata.refusedTarget = literal '$refusedTarget' (BUG)", "$refusedTarget", md.refusedTarget)
  check("import-guard metadata.refusedTargetFile = literal '$refusedTargetFile' (BUG)", "$refusedTargetFile", md.refusedTargetFile)
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. java-import-guard — override self-edge refusal:
//    (a) NO language filter on the mismatch population (amends a non-java row);
//    (b) P5 test is `ownerId === candidateId` (symbol id compared to its own
//        owner id) so it can never be true — the no-op check is dead.
// ─────────────────────────────────────────────────────────────────────────────
{
  const db = mkdb()
  f(db, "fk", "kt/A.kt", "kotlin")
  const kM = s(db, "fk", "foo", "method")
  const ridK = r(db, kM, kM, "overrides", {})
  const out = importGuard.applyJavaOverrideSelfEdgeRefusal(db as any, P)
  check("override self-edge refusal is java-only? (header says java; SQL has no language filter)",
    0, out.withdrawn)
  void ridK

  // (b) P5 dead: build a java overrides row unbound by refusal, declaringType=X,
  // where the only candidate's owner is a DIFFERENT id from candidateId.
  f(db, "fj", "com/ex/Child.java")
  f(db, "fj2", "com/ex/Base.java")
  const base = s(db, "fj2", "Base", "class")
  const baseFoo = s(db, "fj2", "foo", "method", { owner: base })
  const child = s(db, "fj", "Child", "class", { supers: ["Base"] })
  const childFoo = s(db, "fj", "foo", "method", { owner: child })
  const ridO = r(db, childFoo, childFoo, "overrides", { declaringType: "Base" })
  importGuard.applyJavaOverrideSelfEdgeRefusal(db as any, P)
  const r2 = importGuard.applyJavaOverrideDeclaringTypeRebind(db as any, P)
  check("override rebind binds childFoo -> baseFoo", baseFoo, tgtOf(db, ridO))
  check("override rebind counts bound", 1, r2.bound)
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. java-external-declaration — two independent java passes defining
//    `jarName` (column) `bindingPolicy` to the same `declared-external` value?
//    Check the guard: a BOUND project row with target spelling `int` etc.
//    Plus check the file-level predicate vs. `file:...` rel ids with Windows-style
//    or uppercase extension.
// ─────────────────────────────────────────────────────────────────────────────
{
  const db = mkdb()
  f(db, "f1", "com/ex/A.java")
  const m = s(db, "f1", "caller", "method")
  // file-level shape: id `<project>:rel:file:<relPath>:<target>:<kind>:<line>:channel:file-level`
  // uses `LIKE '%.java:%'` — a `.JAVA` file is skipped.
  const idLower = r(db, null, null, "imports", { relationshipType: "single_type_import" }, "p:rel:file:com/ex/A.java:org.junit.Test:single_type_import:1:file", 1)
  db.prepare("UPDATE brain_relationship SET target_external = ? WHERE id = ?").run("org.junit.Test", idLower)
  const out = external.applyJavaExternalDeclaration(db as any, P)
  check("external-declaration promotes lower-case .java file-level import", 1, out.external)
  const idUpper = r(db, null, null, "imports", { relationshipType: "single_type_import" }, "p:rel:file:com/ex/B.JAVA:org.junit.Test:single_type_import:1:file", 1)
  db.prepare("UPDATE brain_relationship SET target_external = ? WHERE id = ?").run("org.junit.Test", idUpper)
  const out2 = external.applyJavaExternalDeclaration(db as any, P)
  check("external-declaration promotes upper-case .JAVA file-level import (LIKE is case-insensitive!)", 1, out2.external)
}

console.log(`\n${failures} FAILURES`)
process.exit(failures > 0 ? 1 : 0)
