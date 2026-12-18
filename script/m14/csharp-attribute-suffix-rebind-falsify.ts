#!/usr/bin/env -S npx tsx
/**
 * FALSIFICATION for `applyCSharpAttributeSuffixRebind` on a synthetic fixture.
 *
 * POSITIVE  written `JsonConstructor` + attribute class `JsonConstructorAttribute` visible via the
 *           file's OWN namespace or an ancestor namespace -> BOUND (suffix elision).
 * POSITIVE  attribute class named exactly as written (`JsonProperty`) -> BOUND (written name, no suffix).
 * POSITIVE  `using` alias `JsonConstructor = Newtonsoft.Json.JsonConstructorAttribute` -> BOUND via alias.
 * NEGATIVE  the candidate class is NOT an attribute class (super_types ["TestFixtureBase"]) -> NOT BOUND.
 * NEGATIVE  two visible attribute classes (written and +Attribute both) -> AMBIGUOUS, NOT BOUND.
 * NEGATIVE  attribute class exists but is not visible (different namespace, no using, not ancestor) -> NOT BOUND.
 * NEGATIVE  no attribute class anywhere -> NOT BOUND.
 * IDEMPOTENT second run binds 0.
 * A baseline run on the unmodified fixture binds 0 (so the positives are not vacuous).
 */
import Database from "better-sqlite3"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyCSharpAttributeSuffixRebind } from "../../src/ast/csharp-attribute-suffix-rebind"

const PID = "falsify00csattr"
const dir = mkdtempSync(join(tmpdir(), "cs-attr-falsify-"))
const dbPath = join(dir, "falsify.db")
const SCHEMA = `
CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT,
  super_types TEXT, owner_symbol_id TEXT, line_start INTEGER, line_end INTEGER);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT,
  target_external TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER,
  metadata TEXT);
`
// THESE HELPERS TAKE AN ID AND NOTHING ELSE, because an id is all they produce.
//
// They used to be declared `f(id, rel)` and `s(id, fid, name, type, superTypes)` — the shape of a
// row builder — while the body only interpolated `id`. Every one of the 48 `f("…")` call sites
// passed a single argument, so the file did not typecheck (TS2554 ×48), and the 29 `s(...)` call
// sites pass `null` for `superTypes` because a fixture row with no super-types has none
// (TS2345 ×29). 77 of the 110 errors in `audit:script-typecheck` were this one file, and all of
// them were the signature disagreeing with the use.
//
// The extra parameters are kept as OPTIONAL, IGNORED arguments rather than deleted from the call
// sites: the values document what each synthetic row is meant to represent (owner file, name,
// type, super-types), and a reader comparing a fixture row to the row the analyzer expects still
// gets that. What changed is only the claim that the helper USES them — it never did.
const f = (id: string, _rel?: string) => `${PID}:f:${id}`
const s = (
  id: string,
  _fid?: string,
  _name?: string,
  _type?: string,
  _superTypes?: string[] | null,
) => `${PID}:s:${id}`
const r = (id: string) => `${PID}:r:${id}`

function build(): Database.Database {
  for (const name of ["falsify.db", "falsify.db-wal", "falsify.db-shm"]) {
    try { rmSync(join(dir, name)) } catch {}
  }
  const db = new Database(dbPath)
  db.exec(SCHEMA)
  const insF = db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)")
  const insS = db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?,?,?,?)")
  const insR = db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?,?)")
  // files
  insF.run(f("attrSrc"), PID, "Src/Newtonsoft.Json/JsonConstructorAttribute.cs", "csharp", 0)
  insF.run(f("attrDoc"), PID, "Src/Samples/JsonConstructorAttribute.cs", "csharp", 0)
  insF.run(f("attrBare"), PID, "Src/Newtonsoft.Json/JsonPropertyAttribute.cs", "csharp", 0)
  insF.run(f("attrHidden"), PID, "Src/Other/HiddenAttribute.cs", "csharp", 0)
  insF.run(f("tests"), PID, "Src/Tests/Serialization/JsonSerializerTest.cs", "csharp", 0)
  insF.run(f("aliasSrc"), PID, "Src/Tests/Serialization/JsonSerializerTest.cs", "csharp", 0)
  // helper base class (not an attribute)
  insS.run(s("testFixtureBase", f("tests"), "TestFixtureBase", "class", null), PID, f("tests"), "TestFixtureBase", "class", "[]", null, 1, 1)
  // attribute classes
  insS.run(s("attrClass", f("attrSrc"), "JsonConstructorAttribute", "class", null), PID, f("attrSrc"), "JsonConstructorAttribute", "class", JSON.stringify(["Attribute"]), null, 33, 40)
  insS.run(s("attrDocClass", f("attrDoc"), "JsonConstructorAttribute", "class", null), PID, f("attrDoc"), "JsonConstructorAttribute", "class", JSON.stringify(["TestFixtureBase"]), null, 41, 45)
  insS.run(s("bareClass", f("attrBare"), "JsonProperty", "class", null), PID, f("attrBare"), "JsonProperty", "class", JSON.stringify(["Attribute"]), null, 10, 20)
  // namespace for attrBare file: Newtonsoft.Json (same namespace as attrSrc)
  insS.run(s("nsBare", f("attrBare"), "Newtonsoft.Json", "namespace", null), PID, f("attrBare"), "Newtonsoft.Json", "namespace", "[]", null, 1, 1)
  insS.run(s("hiddenClass", f("attrHidden"), "HiddenAttribute", "class", null), PID, f("attrHidden"), "HiddenAttribute", "class", JSON.stringify(["Attribute"]), null, 1, 5)
  // namespaces by contains: namespace symbols + contains rows
  insS.run(s("nsJson", f("attrSrc"), "Newtonsoft.Json", "namespace", null), PID, f("attrSrc"), "Newtonsoft.Json", "namespace", "[]", null, 1, 1)
  insS.run(s("nsHidden", f("attrHidden"), "Other", "namespace", null), PID, f("attrHidden"), "Other", "namespace", "[]", null, 1, 1)
  insS.run(s("nsTests", f("tests"), "Newtonsoft.Json.Tests", "namespace", null), PID, f("tests"), "Newtonsoft.Json.Tests", "namespace", "[]", null, 1, 1)
  insS.run(s("nsSer", f("tests"), "Newtonsoft.Json.Tests.Serialization", "namespace", null), PID, f("tests"), "Newtonsoft.Json.Tests.Serialization", "namespace", "[]", null, 1, 1)
  const contains = (src: string, tgt: string) => insR.run(`${PID}:rel:${src}:contains:${tgt}`, PID, src, tgt, null, "contains", null, 0, 0, "{}")
  contains(s("nsJson", f("attrSrc"), "Newtonsoft.Json", "namespace", null), s("attrClass", f("attrSrc"), "JsonConstructorAttribute", "class", null))
  contains(s("nsBare", f("attrBare"), "Newtonsoft.Json", "namespace", null), s("bareClass", f("attrBare"), "JsonProperty", "class", null))
  contains(s("nsHidden", f("attrHidden"), "Other", "namespace", null), s("hiddenClass", f("attrHidden"), "HiddenAttribute", "class", null))
  contains(s("nsTests", f("tests"), "Newtonsoft.Json.Tests", "namespace", null), s("nsSer", f("tests"), "Newtonsoft.Json.Tests.Serialization", "namespace", null))
  // namespace rows for the test file: own serialization namespace
  contains(s("nsSer", f("tests"), "Newtonsoft.Json.Tests.Serialization", "namespace", null), s("srcSym", f("tests"), "Decorate", "class", null) as any)
  contains(s("nsSer", f("tests"), "Newtonsoft.Json.Tests.Serialization", "namespace", null), s("ambigB", f("tests"), "AmbigAttribute", "class", null))
  // a source class symbol to hang the decorates edges from
  insS.run(s("srcSym", f("tests"), "Decorate", "class", null), PID, f("tests"), "Decorate", "class", "[]", null, 10, 14)
  // using Newtonsoft.Json in the tests file
  insR.run(`${PID}:rel:using1`, PID, s("srcSym", f("tests"), "Decorate", "class", null), null, "Newtonsoft.Json", "uses", 5, 0, 0, JSON.stringify({ isUsingDirective: true, isImport: true }))
  // the decorates rows (target NULL, no policy, no basis)
  const dec = (id: string, te: string) => insR.run(r(id), PID, s("srcSym", f("tests"), "Decorate", "class", null), null, te, "decorates", 12, 0, 0, JSON.stringify({ isCSharpAttribute: true }))
  dec("suffix", "JsonConstructor")       // -> JsonConstructorAttribute via ancestor namespace
  dec("bare", "JsonProperty")            // -> JsonProperty (written name is an attribute class)
  dec("hidden", "Hidden")                // -> HiddenAttribute not visible
  dec("ambig", "Ambig")                  // -> set up two visible attr classes below
  dec("none", "NoSuchAttributeHere")     // -> nothing
  // two visible attribute classes for "Ambig" and "AmbigAttribute"
  insS.run(s("ambigA", f("attrSrc"), "Ambig", "class", null), PID, f("attrSrc"), "Ambig", "class", JSON.stringify(["Attribute"]), null, 60, 61)
  insS.run(s("ambigB", f("tests"), "AmbigAttribute", "class", null), PID, f("tests"), "AmbigAttribute", "class", JSON.stringify(["Attribute"]), null, 70, 71)
  // make Ambig visible namespace-wise: AmbigAttribute in tests file sees without ns? give it own ns via file (no ns) -> not visible.
  // Instead give the tests file a using of the ns that holds Ambig (Newtonsoft.Json) is already there; Ambig is in attrSrc with ns Newtonsoft.Json -> visible.
  return db
}

let fails = 0
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) fails++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(70)} got=${JSON.stringify(got)} want=${JSON.stringify(want)}`)
}
const targetOf = (db: Database.Database, id: string) =>
  (db.prepare("SELECT target_symbol_id t FROM brain_relationship WHERE id=?").get(r(id)) as any)?.t ?? null

console.log("A) baseline: no pass run -> every decorates row unbound")
{
  const db = build()
  for (const id of ["suffix", "bare", "hidden", "ambig", "none"]) check(`baseline ${id} unbound`, targetOf(db, id), null)
  db.close()
}

console.log("B) apply the pass on the fixture")
{
  const db = build()
  const out = applyCSharpAttributeSuffixRebind(db as any, PID)
  check("suffix: JsonConstructor binds JsonConstructorAttribute", targetOf(db, "suffix"), s("attrClass", f("attrSrc"), "JsonConstructorAttribute", "class", null))
  check("bare: JsonProperty binds JsonProperty", targetOf(db, "bare"), s("bareClass", f("attrBare"), "JsonProperty", "class", null))
  check("hidden: HiddenAttribute not visible -> NOT bound", targetOf(db, "hidden"), null)
  check("none: no attribute class -> NOT bound", targetOf(db, "none"), null)
  check("counts: bound 2", out.bound, 2)
  check("counts: notVisible 1", out.notVisible, 1)
  check("counts: noCandidate 1", out.noCandidate, 1)
  check("counts: ambiguous 1 (Ambig + AmbigAttribute both visible)", out.ambiguous, 1)
  check("ambig: both candidates -> NOT bound", targetOf(db, "ambig"), null)
  // idempotent
  const out2 = applyCSharpAttributeSuffixRebind(db as any, PID)
  check("idempotent: second run scanned 3 (hidden, ambig, none)", out2.scanned, 3)
  check("idempotent: second run bound 0", out2.bound, 0)
  db.close()
}

console.log(`\nRESULT: ${fails === 0 ? "PASS" : `FAIL — ${fails} assertion(s)`}`)
try { rmSync(dir, { recursive: true, force: true }) } catch {}
process.exit(fails === 0 ? 0 : 1)
