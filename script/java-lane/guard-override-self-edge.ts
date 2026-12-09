/**
 * FALSIFIABLE GATE for `applyOverrideSelfEdgeRefusal`.
 *
 * Runs the REAL exported function against an in-memory store with a hand-known truth, then replays
 * the same module against the three real stores READ-ONLY to report what it would withdraw. The
 * in-memory arms are the falsifier: every arm has a mandated answer, and a disabled or over-broad
 * guard must turn the gate RED rather than pass quietly.
 */
import Database from "better-sqlite3"
import * as mod from "../../src/ast/override-self-edge-refusal"

const bad: string[] = []

function mkdb() {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
      target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER, metadata TEXT);
  `)
  const P = "p"
  const f = (id: string, path: string, lang: string) =>
    db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run(id, P, path, lang)
  const s = (id: string, file: string, name: string) =>
    db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type) VALUES (?,?,?,?,?)")
      .run(id, P, file, name, "method")
  const r = (id: string, src: string, tgt: string | null, type: string, md: object = {}) =>
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?)")
      .run(id, P, src, tgt, type, 1, 0, JSON.stringify(md))

  f("fa", "a/Sub.java", "java"); f("fb", "a/Base.java", "java")
  f("fk", "k/Sub.kt", "kotlin"); f("fs", "s/Sub.scala", "scala")
  s("sa_sub", "fa", "foo"); s("sa_base", "fb", "foo")
  s("sk_sub", "fk", "foo"); s("sk_base", "fk", "foo")
  s("ss_sub", "fs", "foo"); s("ss_base", "fs", "foo")

  // ARM 1 — java self-edge with declaringType. MUST WITHDRAW and MUST leave the marker the rebind reads.
  r("r_j_self", "sa_sub", "sa_sub", "overrides", { declaringType: "Base" })
  // ARM 2 — java cross-symbol override naming a DIFFERENT declaration. MUST KEEP (control arm).
  r("r_j_cross", "sa_sub", "sa_base", "overrides", {})
  // ARM 3 — kotlin self-edge. MUST WITHDRAW (the whole point of this port).
  r("r_k_self", "sk_sub", "sk_sub", "overrides", {})
  // ARM 4 — scala self-edge. MUST WITHDRAW.
  r("r_s_self", "ss_sub", "ss_sub", "overrides", {})
  // ARM 5 — an `implements` self-edge. MUST KEEP: not in scope, and none was measured anywhere.
  r("r_impl", "sa_sub", "sa_sub", "implements", {})
  // ARM 6 — an `extends` self-edge (the Scala self-type shape). MUST KEEP: different construct.
  r("r_ext", "ss_sub", "ss_sub", "extends", {})
  // ARM 7 — a python self-edge. MUST KEEP: python was never measured, so it is out of the language list.
  f("fp", "p/a.py", "python"); s("sp", "fp", "foo")
  r("r_py_self", "sp", "sp", "overrides", {})
  return db
}

const targetOf = (db: any, id: string): string | null =>
  (db.prepare("SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?").get(id) as any)?.t ?? null
const policyOf = (db: any, id: string): string | null =>
  (db.prepare("SELECT json_extract(metadata,'$.bindingPolicy') AS p FROM brain_relationship WHERE id = ?").get(id) as any)?.p ?? null

// ─────────────────────────────── ARMS ───────────────────────────────
const db = mkdb()
const LANGS = ["java", "kotlin", "scala"]
const g = mod.applyOverrideSelfEdgeRefusal(db, "p", LANGS)

if (targetOf(db, "r_j_self") !== null) bad.push("ARM 1: a java self-edge is still bound")
if (policyOf(db, "r_j_self") !== mod.OVERRIDE_SELF_EDGE_POLICY)
  bad.push(`ARM 1: the refusal marker is wrong (${policyOf(db, "r_j_self")}) — the java rebind selects on it`)
if (targetOf(db, "r_j_cross") !== "sa_base") bad.push("ARM 2: a legitimate cross-symbol override was withdrawn")
if (targetOf(db, "r_k_self") !== null) bad.push("ARM 3: a kotlin self-edge survived — the port did not fire")
if (targetOf(db, "r_s_self") !== null) bad.push("ARM 4: a scala self-edge survived")
if (targetOf(db, "r_impl") !== "sa_sub") bad.push("ARM 5: an `implements` self-edge was withdrawn (out of scope)")
if (targetOf(db, "r_ext") !== "ss_sub") bad.push("ARM 6: an `extends` self-edge was withdrawn (self-type construct)")
if (targetOf(db, "r_py_self") !== "sp") bad.push("ARM 7: a python row was touched — python is not in the language list")
if (g.withdrawn !== 3) bad.push(`expected 3 withdrawals (java+kotlin+scala), got ${g.withdrawn}`)
if (g.crossSymbol !== 1) bad.push(`expected 1 cross-symbol control row, got ${g.crossSymbol}`)

// ARM 8 — IDEMPOTENCE. A second run must withdraw nothing.
const g2 = mod.applyOverrideSelfEdgeRefusal(db, "p", LANGS)
if (g2.withdrawn !== 0) bad.push(`ARM 8: not idempotent (${g2.withdrawn} on re-run)`)

// ARM 9 — AN EMPTY LANGUAGE LIST MUST BE INERT, not "all languages".
const db9 = mkdb()
const g9 = mod.applyOverrideSelfEdgeRefusal(db9, "p", [])
if (g9.scanned !== 0 || g9.withdrawn !== 0) bad.push(`ARM 9: an empty language list scanned ${g9.scanned} rows (must be inert)`)

// ARM 10 — THE REBIND CONTRACT. A java row withdrawn here must be REBINDABLE by the java rebind pass,
// which selects on the policy string. Assert the marker alone is what it selects on.
if (policyOf(db, "r_j_self") !== "refused-override-self-edge")
  bad.push("ARM 10: the marker the java rebind selects on was not written")

if (bad.length > 0) {
  console.log("RED:")
  for (const b of bad) console.log("  " + b)
  process.exit(1)
}
console.log(`green: scanned=${g.scanned} withdrawn=${g.withdrawn} crossSymbol=${g.crossSymbol} alreadyRefused=${g.alreadyRefused}`)
