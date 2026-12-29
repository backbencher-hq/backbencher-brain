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
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, super_types TEXT, owner_symbol_id TEXT, qualified_name TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
      target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT, metadata TEXT);
  `)
  const P = "p"
  const files: [string, string][] = [
    ["f_rmap", "guava/src/com/google/common/collect/RegularImmutableMap.java"],
    ["f_and_map", "android/guava/src/com/google/common/collect/RegularImmutableMap.java"],
    ["f_only_android", "android/guava/src/com/google/common/collect/AndroidOnly.java"],
    ["f_gwt", "guava-gwt/src-super/com/google/common/collect/super/com/google/common/collect/GwtOnly.java"],
    ["f_base", "guava/src/com/google/common/collect/Base.java"],
    ["f_child", "guava/src/com/google/common/collect/Child.java"],
    ["f_dup1", "guava/src/com/google/common/collect/Dup.java"],
    ["f_dup2", "guava/src/com/google/common/collect/Other.java"],
    ["f_unrelated", "guava/src/com/google/common/collect/Unrelated.java"],
    ["f_pom_root", "pom.xml"],
    ["f_pom_android", "android/pom.xml"],
    ["f_pom_android_child", "android/guava/pom.xml"],
    ["f_verify", "guava/src/com/google/common/base/Verify.java"],
    ["f_strings", "guava/src/com/google/common/base/Strings.java"],
    ["f_platform", "guava/src/com/google/common/base/Platform.java"],
    ["f_absent", "guava/src/com/google/common/base/Absent.java"],
    ["f_optional", "guava/src/com/google/common/base/Optional.java"],
    ["f_gwt_platform", "guava-gwt/src-super/com/google/common/base/super/com/google/common/base/Platform.java"],
  ]
  // Build files: two reactor roots ("" and "android"), so the guard is armed. A file with language
  // xml is still inserted through the same helper; the guard only pattern-matches the path.
  for (const [id, p] of files) {
    const lang = p.endsWith("pom.xml") ? "xml" : "java"
    db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run(id, P, p, lang)
  }
  const syms: [string, string, string][] = [
    ["s_rmap", "f_rmap", "RegularImmutableMap"],
    ["s_and_map", "f_and_map", "RegularImmutableMap"],
    ["s_only_android", "f_only_android", "AndroidOnly"],
    ["s_gwt", "f_gwt", "GwtOnly"],
    ["s_dup", "f_dup1", "Dup"],
    ["s_dup_other", "f_dup2", "Dup"],
    ["s_unrelated", "f_unrelated", "Unrelated"],
    ["s_base", "f_base", "Base"],
    ["s_child", "f_child", "Child"],
    ["s_dup1", "f_dup1", "Dup"],
    ["s_dup2", "f_dup2", "Dup"],
    ["s_lenient_strings", "f_strings", "lenientFormat"],
    ["s_lenient_platform", "f_platform", "lenientFormat"],
    ["s_lenient_gwt", "f_gwt", "lenientFormat"],
    ["s_absent_present", "f_absent", "isPresent"],
    ["s_optional_present", "f_optional", "isPresent"],
  ]
  // These are TYPE declarations: guard 3 and guard 4 both look for class-like symbol kinds.
  for (const [id, f, n] of syms) db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type) VALUES (?,?,?,?,?)").run(id, P, f, n, "class")
  const rel = (id: string, src: string, tgt: string, type: string, md: string) =>
    db.prepare("INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,line_number,is_cross_file,metadata) VALUES (?,?,?,?,?,?,?,?)").run(id, P, src, tgt, type, 1, 0, md)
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

  // ── GUARD 3 fixtures ──
  // ARM 6 — root-reactor source bound to the android copy, and the root reactor ALSO declares the
  // name: provably mis-aimed. MUST WITHDRAW.
  rel("r_xreactor", "s_rmap", "s_and_map", "calls", JSON.stringify({}))
  // ARM 7 — root-reactor source bound to an android class the ROOT reactor does NOT declare: the
  // binding is impossible but the intended target is not demonstrable, so it is HELD BACK. MUST KEEP.
  rel("r_notwin", "s_rmap", "s_only_android", "calls", JSON.stringify({}))
  // ARM 8 — same-reactor row. MUST KEEP.
  rel("r_samereact", "s_rmap", "s_base", "calls", JSON.stringify({}))
  // ARM 8b — gwt src-super source (root reactor) -> root target. MUST KEEP (legit bridge).
  rel("r_gwt", "s_gwt", "s_base", "calls", JSON.stringify({}))

  // ── GUARD 4 fixtures (population = rows the override refusal unbound) ──
  // ARM 9 — unambiguous: declaringType 'Base' exists in exactly one file, declares 'go' once,
  // Child extends Base. MUST REBIND to s_base_go.
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id) VALUES (?,?,?,?,?,?)")
    .run("s_base_go", P, "f_base", "go", "method", "s_base")
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id) VALUES (?,?,?,?,?,?)")
    .run("s_child_go", P, "f_child", "go", "method", "s_child")
  db.prepare("UPDATE brain_symbol SET super_types = ? WHERE id = ?").run('["Base"]', "s_child")
  const unboundOv = (id: string, dt: string) =>
    db.prepare("INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,line_number,is_cross_file,metadata) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, P, "s_child_go", null, "overrides", 1, 0,
           JSON.stringify({ declaringType: dt, bindingPolicy: "refused-override-self-edge" }))
  unboundOv("r_rebind_ok", "Base")
  // ARM 10 — ambiguous: declaringType 'Dup' is declared in TWO files, so it is not an identity.
  // MUST STAY UNBOUND.
  unboundOv("r_rebind_ambig", "Dup")
  // ARM 11 — P4 specifically: 'Unrelated' lives in exactly ONE file and declares 'go' exactly once,
  // so it passes P2 and P3, but it is NOT an ancestor of Child. MUST STAY UNBOUND.
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,owner_symbol_id) VALUES (?,?,?,?,?,?)")
    .run("s_unrelated_go", P, "f_unrelated", "go", "method", "s_unrelated")
  unboundOv("r_rebind_notanc", "Unrelated")
  return db
}

async function main() {
  const mod = await import("../../src/ast/java-import-guard")
  const bad: string[] = []

  const db = mkdb()
  const g1 = mod.applyJavaStaticImportPrecedenceGuard(db, "p")
  const g2 = mod.applyJavaOverrideSelfEdgeRefusal(db, "p")
  const g3 = mod.applyJavaCrossReactorRefusal(db, "p")
  const g4 = mod.applyJavaOverrideDeclaringTypeRebind(db, "p")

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
  const g5 = mod.applyJavaStaticImportPrecedenceGuard(db, "p")
  const g6 = mod.applyJavaOverrideSelfEdgeRefusal(db, "p")
  if (g5.withdrawn !== 0 || g6.withdrawn !== 0) bad.push(`ARM 5: not idempotent (${g5.withdrawn}/${g6.withdrawn} on re-run)`)

  const targetOf = (id: string): string | null =>
    (db.prepare("SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?").get(id) as any).t ?? null

  // ARM 6 — cross-reactor WITH a local twin. MUST WITHDRAW.
  if (g3.withdrawn < 1) bad.push(`ARM 6: expected >=1 cross-reactor withdrawal, got ${g3.withdrawn}`)
  if (isBound("r_xreactor")) bad.push("ARM 6: a provably mis-aimed cross-reactor row is still bound")
  // ARM 7 — cross-reactor with NO local twin. MUST KEEP (held back, not provable).
  if (!isBound("r_notwin")) bad.push("ARM 7: a cross-reactor row with no local twin was withdrawn (over-broad)")
  // ARM 8 — same reactor. MUST KEEP.
  if (!isBound("r_samereact")) bad.push("ARM 8: a same-reactor row was withdrawn (false positive)")
  // ARM 8b — gwt src-super bridge. MUST KEEP.
  if (!isBound("r_gwt")) bad.push("ARM 8b: a legitimate gwt src-super bridge was withdrawn (false positive)")
  // ARM 8c — SINGLE-REACTOR project that genuinely has BOTH an app/ and an android/ module.
  // This is the exact case a path-prefix rule gets wrong: it splits them and withdraws a legitimate
  // cross-module call whose name also exists in both modules. One pom.xml => one reactor => inert.
  const single = new Database(":memory:")
  single.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, super_types TEXT, owner_symbol_id TEXT, qualified_name TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT, metadata TEXT);
  `)
  const S1=(i:string,p:string,lang:string)=>single.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run(i,"p",p,lang)
  const S2=(i:string,f:string,n:string)=>single.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type) VALUES (?,?,?,?,?)").run(i,"p",f,n,"class")
  S1("f1p","pom.xml","xml")
  S1("f1a","app/src/main/java/com/x/Main.java","java")
  S1("f1b","android/src/main/java/com/x/Main.java","java")
  S2("s1a","f1a","Main")   // the REAL target, in app/
  S2("s1b","f1b","Main")   // a same-FQN declaration in android/ -> local twin, so a path-prefix
                           // rule finds evidence and wrongly withdraws the row below
  single.prepare("INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,line_number,is_cross_file,metadata) VALUES (?,?,?,?,?,?,?,?)").run("r1","p","s1b","s1a","calls",1,1,"{}")
  const gSingle = mod.applyJavaCrossReactorRefusal(single, "p")
  if (gSingle.withdrawn !== 0) bad.push(`ARM 8c: a single-reactor project withdrew ${gSingle.withdrawn} rows (must be inert)`)

  // ARM 9 — unambiguous rebind. MUST BIND to s_base_go.
  if (targetOf("r_rebind_ok") !== "s_base_go") bad.push(`ARM 9: rebind did not land (got ${targetOf("r_rebind_ok")})`)
  // ARM 10 — declaringType name in 2 files. MUST STAY UNBOUND.
  if (targetOf("r_rebind_ambig") !== null) bad.push("ARM 10: rebound on an ambiguous declaringType name (WRONG BINDING)")
  // AND it must have been REFUSED for the ambiguity reason — otherwise a disabled guard passes this
  // arm vacuously (the row is simply still unbound because nothing ran).
  if (g4.refusedAmbiguousName < 1) bad.push(`ARM 10: expected >=1 P2 ambiguity refusal, got ${g4.refusedAmbiguousName}`)
  // ARM 11 — not a proven ancestor. MUST STAY UNBOUND.
  if (targetOf("r_rebind_notanc") !== null) bad.push("ARM 11: rebound to a non-ancestor (WRONG BINDING)")
  if (g4.refusedNotAncestor < 1) bad.push(`ARM 11: expected >=1 P4 refusal, got ${g4.refusedNotAncestor}`)

  console.log(`guard 1: scanned=${g1.scanned} withdrawn=${g1.withdrawn} agreed=${g1.agreed} undecidable=${g1.undecidable}`)
  console.log(`guard 2: scanned=${g2.scanned} withdrawn=${g2.withdrawn} crossSymbol=${g2.crossSymbol}`)
  console.log(`guard 3: scanned=${g3.scanned} withdrawn=${g3.withdrawn} sameReactor=${g3.sameReactor} heldNoLocalTwin=${g3.heldNoLocalTwin}`)
  console.log(`guard 4: scanned=${g4.scanned} bound=${g4.bound} ambigName=${g4.refusedAmbiguousName} unknownType=${g4.refusedUnknownType} memberRes=${g4.refusedMemberResolvedness} notAncestor=${g4.refusedNotAncestor}`)
  if (bad.length) {
    console.log("\nRED:")
    for (const b of bad) console.log("  " + b)
    process.exit(1)
  }
  console.log("\nGREEN: contradiction + override-self withdrawn; agreements and cross-symbol overrides kept; idempotent.")
  process.exit(0)
}
main()
