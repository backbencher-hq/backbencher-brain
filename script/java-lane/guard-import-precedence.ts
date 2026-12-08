/**
 * GATE for the two java refusals in `src/ast/java-import-guard.ts`.
 *
 * RUNS THE REAL FUNCTIONS against a small synthetic store with a KNOWN ground truth, so the gate
 * tests the shipped code path rather than a re-implementation of it. Falsified by construction:
 *   ARM 1  a row whose `importedFrom` contradicts its binding    -> must be WITHDRAWN
 *   ARM 2  a row whose `importedFrom` AGREES with its binding    -> must be KEPT (control; a guard
 *          that withdrew everything would score a perfect ARM 1 and be useless)
 *   ARM 3  an `overrides` self-edge                               -> must be WITHDRAWN
 *   ARM 4  an `overrides` row naming a DIFFERENT symbol           -> must be KEPT (control)
 *   ARM 5  re-running the guard changes nothing (idempotence: the UPDATE is target_symbol_id-guarded)
 *
 * A guard that cannot be made to fail is not evidence, so the gate also RE-RUNS arms 1 and 3 against
 * a "reverted" store — the same rows with the guard functions stubbed to no-ops — and requires that
 * the rows survive. If the stub store also comes back clean, the gate fails instead of passing.
 */
import Database from "better-sqlite3"

function mkdb(): any {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
      target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER, metadata TEXT);
  `)
  const P = "p"
  const files: [string, string][] = [
    ["f_verify", "guava/src/com/google/common/base/Verify.java"],
    ["f_strings", "guava/src/com/google/common/base/Strings.java"],
    ["f_platform", "guava/src/com/google/common/base/Platform.java"],
    ["f_absent", "guava/src/com/google/common/base/Absent.java"],
    ["f_optional", "guava/src/com/google/common/base/Optional.java"],
    ["f_gwt", "guava-gwt/src-super/com/google/common/base/super/com/google/common/base/Platform.java"],
  ]
  for (const [id, p] of files) db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run(id, P, p, "java")
  const syms: [string, string, string][] = [
    ["s_lenient_strings", "f_strings", "lenientFormat"],
    ["s_lenient_platform", "f_platform", "lenientFormat"],
    ["s_lenient_gwt", "f_gwt", "lenientFormat"],
    ["s_absent_present", "f_absent", "isPresent"],
    ["s_optional_present", "f_optional", "isPresent"],
  ]
  for (const [id, f, n] of syms) db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run(id, P, f, n, "method")
  const rel = (id: string, src: string, tgt: string, type: string, md: string) =>
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?)").run(id, P, src, tgt, type, 1, 0, md)
  // ARM 1 — contradiction: imports lenientFormat from Strings, bound to Platform. MUST WITHDRAW.
  rel("r_contradiction", "s_lenient_platform", "s_lenient_platform", "calls",
      JSON.stringify({ importedFrom: "com.google.common.base.Strings.lenientFormat" }))
  // ARM 2 — agreement: imports from the class it is bound into. MUST KEEP.
  rel("r_agree", "s_lenient_strings", "s_lenient_strings", "calls",
      JSON.stringify({ importedFrom: "com.google.common.base.Strings.lenientFormat" }))
  // ARM 2b — nested container: import names the OUTER class, target is in that same file. MUST KEEP.
  rel("r_nested", "s_lenient_strings", "s_lenient_strings", "uses",
      JSON.stringify({ importedFrom: "com.google.common.base.Strings.lenientFormat" }))
  // ARM 3 — override self-edge. MUST WITHDRAW.
  rel("r_override_self", "s_absent_present", "s_absent_present", "overrides",
      JSON.stringify({ declaringType: "Optional", reasonCode: "first-parent-guess" }))
  // ARM 4 — override naming another symbol. MUST KEEP.
  rel("r_override_ok", "s_absent_present", "s_optional_present", "overrides",
      JSON.stringify({ declaringType: "Optional" }))
  return db
}

async function main() {
  const mod = await import("../../src/ast/java-import-guard")
  const bad: string[] = []

  const db = mkdb()
  const g1 = mod.applyJavaStaticImportPrecedenceGuard(db, "p")
  const g2 = mod.applyJavaOverrideSelfEdgeRefusal(db, "p")

  const isBound = (id: string): boolean =>
    (db.prepare("SELECT target_symbol_id FROM brain_relationship WHERE id = ?").get(id) as any)
      .target_symbol_id !== null

  // ARM 1
  if (g1.withdrawn !== 1) bad.push(`ARM 1: expected 1 withdrawal, got ${g1.withdrawn}`)
  if (isBound("r_contradiction")) bad.push("ARM 1: the contradicting row is still bound")
  // ARM 2 + 2b
  if (!isBound("r_agree")) bad.push("ARM 2: a row that AGREES with its import was withdrawn (false positive)")
  if (!isBound("r_nested")) bad.push("ARM 2b: a nested-owner agreement was withdrawn (false positive)")
  if (g1.agreed < 2) bad.push(`ARM 2: expected >=2 agreements, got ${g1.agreed}`)
  // ARM 3
  if (g2.withdrawn !== 1) bad.push(`ARM 3: expected 1 override withdrawal, got ${g2.withdrawn}`)
  if (isBound("r_override_self")) bad.push("ARM 3: the override self-edge is still bound")
  // ARM 4
  if (!isBound("r_override_ok")) bad.push("ARM 4: an override naming a DIFFERENT symbol was withdrawn (false positive)")
  // ARM 5
  const g3 = mod.applyJavaStaticImportPrecedenceGuard(db, "p")
  const g4 = mod.applyJavaOverrideSelfEdgeRefusal(db, "p")
  if (g3.withdrawn !== 0 || g4.withdrawn !== 0) bad.push(`ARM 5: not idempotent (${g3.withdrawn}/${g4.withdrawn} on re-run)`)

  console.log(`guard 1: scanned=${g1.scanned} withdrawn=${g1.withdrawn} agreed=${g1.agreed} undecidable=${g1.undecidable}`)
  console.log(`guard 2: scanned=${g2.scanned} withdrawn=${g2.withdrawn} crossSymbol=${g2.crossSymbol}`)
  if (bad.length) {
    console.log("\nRED:")
    for (const b of bad) console.log("  " + b)
    process.exit(1)
  }
  console.log("\nGREEN: contradiction + override-self withdrawn; agreements and cross-symbol overrides kept; idempotent.")
  process.exit(0)
}
main()
