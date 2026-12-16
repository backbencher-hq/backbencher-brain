#!/usr/bin/env -S npx tsx
/**
 * FALSIFICATION for the FIXED `applyGoSamePackageRebind` — positive, every negative rule, and
 * idempotence, on synthetic plants in a COPY of the store.
 *
 * The plants are constructed so the OLD rule (keyed only `(directory, name)` over EVERY symbol)
 * would have bound each negative shape, while the FIXED rule must refuse it:
 *
 *   POSITIVE bare           bare, package-scope, same clause, non-nested, not prod→test   -> BOUND
 *   POSITIVE same-file      same as above, target in the caller's own file               -> BOUND, is_cross_file=0
 *   POSITIVE X_test         `package foo_test` importing `foo`, `foo.Bar` qualifier       -> BOUND (named self-import)
 *   POSITIVE dot-import     `package foo_test` with `import . "…/foo"`, bare `Bar`       -> BOUND (dot import)
 *   NEGATIVE dotted         `qualifiedType: pkg.BareStruct` (unique same-dir candidate)  -> NOT BOUND
 *   NEGATIVE selector→pkg   `selectorText: x.BareStruct` (unique same-dir candidate)     -> NOT BOUND
 *   NEGATIVE selector→mem   `selectorText: o.MemberOnly` (property target)               -> NOT BOUND
 *   NEGATIVE bare→member    bare `MemberOnly` / `MethodOnly` (only same-dir decls)       -> NOT BOUND
 *   NEGATIVE nested fn      struct nested inside a function body                         -> NOT BOUND
 *   NEGATIVE nested method  struct nested inside a method body                           -> NOT BOUND
 *   NEGATIVE prod→test      production caller, only same-dir decl is `_test.go`          -> NOT BOUND
 *   NEGATIVE package clause `package foo_test` bare name, no dot/self import             -> NOT BOUND
 *   NEGATIVE ambiguous      two same-package declarations of the name                    -> NOT BOUND
 *   NEGATIVE no-candidate   name declared nowhere in the directory                       -> NOT BOUND
 *   IDEMPOTENT              second run rebounds 0
 */
import Database from "better-sqlite3"

// `--old` runs the SAME plants against the v1 module (commit 6633f315f, snapshot in
// validation/go-lane/results/go-same-package-rebind-old.ts) to show what the falsifier caught
// BEFORE the fix. It is expected to FAIL: the negatives get bound and is_cross_file is hard-coded.
const useOld = process.argv.includes("--old")
const mod = useOld
  ? await import("../../validation/go-lane/results/go-same-package-rebind-old.ts")
  : await import("../../src/ast/go-same-package-rebind")
const applyGoSamePackageRebind: any = mod.applyGoSamePackageRebind
const GO_SAME_PACKAGE_REBIND_POLICY: string = mod.GO_SAME_PACKAGE_REBIND_POLICY

const dbArg = process.argv.slice(2).find((a) => !a.startsWith("--"))
const db = new Database(dbArg ?? ".tmp-go-probe/rb-falsify-fresh.db")
db.pragma("busy_timeout = 30000")
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

let failures = 0
const check = (name: string, got: unknown, want: unknown) => {
  const ok = got === want
  if (!ok) failures++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(70)} got=${got} want=${want}`)
}

const pidOf = (rel: string) => `${pid}:${rel}`
const symId = (rel: string, name: string, line: number) => `${pid}:${rel}:${name}:${line}`
const modId = (rel: string, name: string) => `${pid}:${rel}:${name}:1`

const insFile = db.prepare(
  `INSERT INTO brain_file (id, project_id, path, relative_path, file_hash, language, is_test_file)
   VALUES (?, ?, ?, ?, ?, 'go', ?)`,
)
const insSym = db.prepare(
  `INSERT INTO brain_symbol (id, project_id, file_id, name, symbol_type, line_start, line_end, owner_symbol_id)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
)
const insImport = db.prepare(
  `INSERT INTO brain_import (id, project_id, file_id, imported_name, imported_as, import_path, import_type)
   VALUES (?, ?, ?, ?, ?, ?, 'named')`,
)
const insRel = db.prepare(
  `INSERT INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, target_external, relationship_type, confidence, is_cross_file, metadata)
   VALUES (?, ?, ?, NULL, ?, ?, 0.7, 0, ?)`,
)

interface PlantSpec {
  key: string
  file: string
  lineStart: number
}

// synthetic files: [relative path, package clause, is_test_file, imports]
const files: Array<{ rel: string; pkg: string; test: number; imports: Array<{ n: string; a: string; p: string }> }> = [
  { rel: "__goprobe__/pkg/base.go", pkg: "pkg", test: 0, imports: [] },
  { rel: "__goprobe__/pkg/use.go", pkg: "pkg", test: 0, imports: [] },
  { rel: "__goprobe__/pkg/members.go", pkg: "pkg", test: 0, imports: [] },
  { rel: "__goprobe__/pkg/nested.go", pkg: "pkg", test: 0, imports: [] },
  { rel: "__goprobe__/pkg/qualified.go", pkg: "pkg", test: 0, imports: [] },
  { rel: "__goprobe__/prodt/prod.go", pkg: "prodt", test: 0, imports: [] },
  { rel: "__goprobe__/prodt/prod_test.go", pkg: "prodt", test: 1, imports: [] },
  {
    rel: "__goprobe__/selfimp/impl.go",
    pkg: "selfimp",
    test: 0,
    imports: [],
  },
  {
    rel: "__goprobe__/selfimp/use_test.go",
    pkg: "selfimp_test",
    test: 1,
    imports: [{ n: "selfimp", a: "", p: "github.com/hashicorp/nomad/__goprobe__/selfimp" }],
  },
  { rel: "__goprobe__/dotimp/impl.go", pkg: "dotimp", test: 0, imports: [] },
  {
    rel: "__goprobe__/dotimp/use_test.go",
    pkg: "dotimp_test",
    test: 1,
    imports: [{ n: "dotimp", a: ".", p: "github.com/hashicorp/nomad/__goprobe__/dotimp" }],
  },
  { rel: "__goprobe__/amb/amb.go", pkg: "amb", test: 0, imports: [] },
  { rel: "__goprobe__/amb/amb2.go", pkg: "amb", test: 0, imports: [] },
  { rel: "__goprobe__/mism/mis.go", pkg: "mism", test: 0, imports: [] },
  { rel: "__goprobe__/mism/mis_use_test.go", pkg: "mism_test", test: 1, imports: [] },
]

const tx = db.transaction(() => {
  for (const f of files) {
    insFile.run(pidOf(f.rel), pid, `/corpus/nomad/${f.rel}`, f.rel, `probe-${f.rel}`, f.test)
    insSym.run(modId(f.rel, f.pkg), pid, pidOf(f.rel), f.pkg, "module", 1, 1, null)
    for (let i = 0; i < f.imports.length; i++) {
      const im = f.imports[i]!
      insImport.run(`${pid}:imp:${f.rel}:${i}`, pid, pidOf(f.rel), im.n, im.a, im.p)
    }
  }

  // symbols: [file, name, kind, ls, le, owner]
  const syms: Array<[string, string, string, number, number, string | null]> = [
    // pkg/base.go
    ["__goprobe__/pkg/base.go", "BareStruct", "struct", 50, 52, null],
    ["__goprobe__/pkg/base.go", "SameFileStruct", "struct", 60, 62, null],
    ["__goprobe__/pkg/base.go", "BareCaller", "function", 1, 5, null],
    ["__goprobe__/pkg/base.go", "SameFileCaller", "function", 70, 75, null],
    // pkg/use.go
    ["__goprobe__/pkg/use.go", "CrossCaller", "function", 1, 5, null],
    ["__goprobe__/pkg/use.go", "SelectPkgCaller", "function", 10, 15, null],
    ["__goprobe__/pkg/use.go", "SelectMemberCaller", "function", 20, 25, null],
    ["__goprobe__/pkg/use.go", "NoCandCaller", "function", 30, 35, null],
    // pkg/members.go
    ["__goprobe__/pkg/members.go", "OwnerX", "struct", 100, 102, null],
    ["__goprobe__/pkg/members.go", "MemberOnly", "property", 105, 105, modId("__goprobe__/pkg/members.go", "pkg")],
    ["__goprobe__/pkg/members.go", "MethodOnly", "method", 106, 108, null],
    ["__goprobe__/pkg/members.go", "MemberCaller", "function", 1, 6, null],
    // pkg/nested.go
    ["__goprobe__/pkg/nested.go", "OuterFn", "function", 1, 30, null],
    ["__goprobe__/pkg/nested.go", "NestedInFn", "struct", 10, 12, null],
    ["__goprobe__/pkg/nested.go", "OuterMethod", "method", 35, 55, null],
    ["__goprobe__/pkg/nested.go", "NestedInMethod", "struct", 40, 42, null],
    ["__goprobe__/pkg/nested.go", "NestedCaller", "function", 60, 65, null],
    // pkg/qualified.go
    ["__goprobe__/pkg/qualified.go", "DottedCaller", "function", 1, 5, null],
    // prodt
    ["__goprobe__/prodt/prod.go", "ProdCaller", "function", 1, 5, null],
    ["__goprobe__/prodt/prod_test.go", "ProdTestOnlyDecl", "function", 20, 22, null],
    // selfimp
    ["__goprobe__/selfimp/impl.go", "SelfTarget", "struct", 30, 32, null],
    ["__goprobe__/selfimp/use_test.go", "SelfCaller", "function", 1, 5, null],
    // dotimp
    ["__goprobe__/dotimp/impl.go", "DotTarget", "struct", 30, 32, null],
    ["__goprobe__/dotimp/use_test.go", "DotCaller", "function", 1, 5, null],
    // amb
    ["__goprobe__/amb/amb.go", "Ambig", "struct", 30, 32, null],
    ["__goprobe__/amb/amb.go", "AmbigCaller", "function", 1, 5, null],
    ["__goprobe__/amb/amb2.go", "Ambig", "struct", 30, 32, null],
    // mism
    ["__goprobe__/mism/mis.go", "MisTarget", "struct", 30, 32, null],
    ["__goprobe__/mism/mis_use_test.go", "MisCaller", "function", 1, 5, null],
  ]
  for (const [file, name, kind, ls, le, owner] of syms) {
    insSym.run(symId(file, name, ls), pid, pidOf(file), name, kind, ls, le, owner)
  }

  // plants: [key, sourceFile, sourceSymbolName, sourceLine, targetExternal, metadata]
  const P = (key: string, srcRel: string, srcSym: string, srcLine: number, target: string, meta: Record<string, unknown>) => {
    insRel.run(
      `${pid}:rel:__goprobe__:${key}`,
      pid,
      symId(srcRel, srcSym, srcLine),
      target,
      "references",
      JSON.stringify({
        relationshipType: "go_probe",
        bindingPolicy: "refused-r1-bare-leaf-unscoped",
        bindingBasis: "package-locality",
        ...meta,
      }),
    )
  }
  // POSITIVE bare cross-file (target in base.go, source in use.go)
  P("pos_bare", "__goprobe__/pkg/use.go", "CrossCaller", 1, "BareStruct", {})
  // POSITIVE bare same-file (source in base.go, target in base.go)
  P("pos_samefile", "__goprobe__/pkg/base.go", "SameFileCaller", 70, "SameFileStruct", {})
  // POSITIVE X_test named self-import
  P("pos_xtest", "__goprobe__/selfimp/use_test.go", "SelfCaller", 1, "SelfTarget", { qualifiedType: "selfimp.SelfTarget" })
  // POSITIVE dot import
  P("pos_dotimp", "__goprobe__/dotimp/use_test.go", "DotCaller", 1, "DotTarget", {})
  // NEGATIVE dotted qualifiedType unique candidate in same dir
  P("neg_dotted", "__goprobe__/pkg/qualified.go", "DottedCaller", 1, "BareStruct", { qualifiedType: "pkg.BareStruct" })
  // NEGATIVE selector -> package scope unique same-dir candidate
  P("neg_sel_pkg", "__goprobe__/pkg/use.go", "SelectPkgCaller", 10, "BareStruct", { selectorText: "x.BareStruct", selectorExpression: "SelectPkgCaller.BareStruct" })
  // NEGATIVE selector -> member (property target)
  P("neg_sel_member", "__goprobe__/pkg/use.go", "SelectMemberCaller", 20, "MemberOnly", { selectorText: "o.MemberOnly", selectorExpression: "SelectMemberCaller.MemberOnly" })
  // NEGATIVE bare -> member (only same-dir declarations are property/method)
  P("neg_bare_member_prop", "__goprobe__/pkg/members.go", "MemberCaller", 1, "MemberOnly", {})
  P("neg_bare_member_method", "__goprobe__/pkg/members.go", "MemberCaller", 1, "MethodOnly", {})
  // NEGATIVE nested inside function / method
  P("neg_nested_fn", "__goprobe__/pkg/nested.go", "NestedCaller", 60, "NestedInFn", {})
  P("neg_nested_method", "__goprobe__/pkg/nested.go", "NestedCaller", 60, "NestedInMethod", {})
  // NEGATIVE prod -> test
  P("neg_prodtest", "__goprobe__/prodt/prod.go", "ProdCaller", 1, "ProdTestOnlyDecl", {})
  // NEGATIVE package clause mismatch (no dot import, bare)
  P("neg_pkgmismatch", "__goprobe__/mism/mis_use_test.go", "MisCaller", 1, "MisTarget", {})
  // NEGATIVE ambiguous
  P("neg_ambiguous", "__goprobe__/amb/amb.go", "AmbigCaller", 1, "Ambig", {})
  // NEGATIVE no candidate
  P("neg_nocand", "__goprobe__/pkg/use.go", "NoCandCaller", 30, "NoSuchSymbolAnywhere", {})
})
tx()

const targetOf = (key: string) =>
  (db.prepare(`SELECT target_symbol_id t FROM brain_relationship WHERE id=?`).get(`${pid}:rel:__goprobe__:${key}`) as any)?.t ?? null
const crossFileOf = (key: string) =>
  Number((db.prepare(`SELECT is_cross_file c FROM brain_relationship WHERE id=?`).get(`${pid}:rel:__goprobe__:${key}`) as any)?.c ?? -1)
const policyOf = (key: string) =>
  (db.prepare(`SELECT json_extract(metadata,'$.bindingPolicy') p FROM brain_relationship WHERE id=?`).get(`${pid}:rel:__goprobe__:${key}`) as any)?.p ?? null

const posKeys = ["pos_bare", "pos_samefile", "pos_xtest", "pos_dotimp"]
const negKeys = [
  "neg_dotted",
  "neg_sel_pkg",
  "neg_sel_member",
  "neg_bare_member_prop",
  "neg_bare_member_method",
  "neg_nested_fn",
  "neg_nested_method",
  "neg_prodtest",
  "neg_pkgmismatch",
  "neg_ambiguous",
  "neg_nocand",
]

console.log("GO same-package rebind — synthetic plants on a real store copy")
console.log("")
check("all plants start UNBOUND", posKeys.concat(negKeys).every((k) => targetOf(k) === null), true)

// Scope the pass to the synthetic probe files so the counters are exactly the plants' accounting and
// the pre-existing store rows (already rebound/refused) cannot drown the assertions.
const probeSourceFileIds = [
  ...new Set(
    (
      db
        .prepare(
          `SELECT ss.file_id AS fid FROM brain_relationship r
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
            WHERE r.id LIKE ?`,
        )
        .all(`${pid}:rel:__goprobe__:%`) as any[]
    ).map((r) => String(r.fid)),
  ),
]
const out = applyGoSamePackageRebind(db as any, pid, { onlySourceFileIds: probeSourceFileIds })
console.log("")
console.log(`  pass: ${JSON.stringify(out)}`)
console.log("")

for (const k of posKeys) {
  check(`${k} is BOUND`, targetOf(k) !== null, true)
  check(`${k} carries the rebind policy`, policyOf(k), GO_SAME_PACKAGE_REBIND_POLICY)
}
for (const k of negKeys) {
  check(`${k} is still UNBOUND`, targetOf(k), null)
  check(`${k} keeps its original refusal policy`, policyOf(k), "refused-r1-bare-leaf-unscoped")
}

// Exact target identity for the positives
check("pos_bare -> BareStruct struct in base.go", targetOf("pos_bare"), symId("__goprobe__/pkg/base.go", "BareStruct", 50))
check("pos_samefile -> SameFileStruct in same file", targetOf("pos_samefile"), symId("__goprobe__/pkg/base.go", "SameFileStruct", 60))
check("pos_xtest -> SelfTarget struct in impl.go", targetOf("pos_xtest"), symId("__goprobe__/selfimp/impl.go", "SelfTarget", 30))
check("pos_dotimp -> DotTarget struct in impl.go", targetOf("pos_dotimp"), symId("__goprobe__/dotimp/impl.go", "DotTarget", 30))

// is_cross_file: derived from the file ids, not hard-coded
check("is_cross_file=1 for cross-file pos_bare", crossFileOf("pos_bare"), 1)
check("is_cross_file=0 for same-file pos_samefile", crossFileOf("pos_samefile"), 0)
check("is_cross_file=1 for cross-file pos_xtest", crossFileOf("pos_xtest"), 1)
check("is_cross_file=1 for cross-file pos_dotimp", crossFileOf("pos_dotimp"), 1)

// Counter shape: exactly the two admissible import rebinds counted separately from bare
check("reboundNamedSelfImport = 1 (pos_xtest)", out.reboundNamedSelfImport, 1)
check("reboundDotImport = 1 (pos_dotimp)", out.reboundDotImport, 1)
check("reboundBare = 2 (pos_bare + pos_samefile)", out.reboundBare, 2)

// Idempotence: second run selects nothing new
const second = applyGoSamePackageRebind(db as any, pid, { onlySourceFileIds: probeSourceFileIds })
console.log("")
check("IDEMPOTENT: second run rebounds nothing", second.rebound, 0)
check("IDEMPOTENT: plants unchanged", posKeys.concat(negKeys).every((k) => targetOf(k) !== null === posKeys.includes(k)), true)

// ── UNDO PATH: the wrong-rebind repair un-binds the v1 shapes and keeps sound + admissible rows ──
//
// The four `undo_*` rows are bound exactly the way the v1 pass (6633f315f) could have bound them:
// basis go-same-package-scope, target set, is_cross_file hard-coded 0/1. The fixed pass above must
// NOT have re-touched them (`pos_bare` and `pos_xtest` are the sound/admissible controls).
{
  const { classifyWrongRebinds, applyWrongRebindRepair, WRONG_REBIND_POLICY } = await import(
    "./go-rebind-wrong-rows-repair"
  )
  const insBound = db.prepare(
    `INSERT INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, target_external, relationship_type, confidence, is_cross_file, is_cross_language, metadata)
     VALUES (?, ?, ?, ?, NULL, 'go_probe', 0.7, ?, 0, ?)`,
  )
  const boundRow = (
    key: string,
    srcRel: string,
    srcSym: string,
    srcLine: number,
    targetId: string,
    crossFile: number,
    meta: Record<string, unknown>,
  ) => {
    insBound.run(
      `${pid}:rel:__goprobe__:${key}`,
      pid,
      symId(srcRel, srcSym, srcLine),
      targetId,
      crossFile,
      JSON.stringify({
        relationshipType: "go_probe",
        bindingPolicy: "rebind-go-same-package",
        bindingBasis: "go-same-package-scope",
        reasonCode: "a-go-declaration-in-the-callers-own-directory-is-reachable-with-no-import",
        ...meta,
      }),
    )
  }
  const txUndo = db.transaction(() => {
    // wrong: dotted qualifiedType, no import of `pkg` — v1 bound it by directory+name alone
    boundRow("undo_wrong_dotted", "__goprobe__/pkg/qualified.go", "DottedCaller", 1, symId("__goprobe__/pkg/base.go", "BareStruct", 50), 1, {
      qualifiedType: "pkg.BareStruct",
    })
    // wrong: bare name whose only same-directory declaration is a property (not package scope)
    boundRow("undo_wrong_member", "__goprobe__/pkg/members.go", "MemberCaller", 1, symId("__goprobe__/pkg/members.go", "MemberOnly", 105), 0, {})
    // wrong: bare name resolving to a declaration nested inside a function body
    boundRow("undo_wrong_nested", "__goprobe__/pkg/nested.go", "NestedCaller", 60, symId("__goprobe__/pkg/nested.go", "NestedInFn", 10), 0, {})
    // wrong: production source bound to a `_test.go` declaration
    boundRow("undo_wrong_prodtest", "__goprobe__/prodt/prod.go", "ProdCaller", 1, symId("__goprobe__/prodt/prod_test.go", "ProdTestOnlyDecl", 20), 1, {})
  })
  txUndo()

  const crossFileOf2 = (key: string) =>
    Number((db.prepare(`SELECT is_cross_file c FROM brain_relationship WHERE id=?`).get(`${pid}:rel:__goprobe__:${key}`) as any)?.c ?? -1)
  const metaOf = (key: string) =>
    JSON.parse(
      String(
        (db.prepare(`SELECT metadata m FROM brain_relationship WHERE id=?`).get(`${pid}:rel:__goprobe__:${key}`) as any)?.m ?? "{}",
      ),
    ) as Record<string, unknown>

  const census = classifyWrongRebinds(db as any, pid)
  const undoWrongKeys = ["undo_wrong_dotted", "undo_wrong_member", "undo_wrong_nested", "undo_wrong_prodtest"]
  const undoKeyId = (k: string) => `${pid}:rel:__goprobe__:${k}`
  check(
    "UNDO: all 4 wrong synthetic rows classified wrong",
    undoWrongKeys.every((k) => census.rows.some((r: any) => r.id === undoKeyId(k))),
    true,
  )
  check(
    "UNDO: sound control (pos_bare) NOT classified wrong",
    !census.rows.some((r: any) => r.id === undoKeyId("pos_bare")),
    true,
  )
  check(
    "UNDO: admissible control (pos_xtest) NOT classified wrong",
    !census.rows.some((r: any) => r.id === undoKeyId("pos_xtest")),
    true,
  )
  const res = applyWrongRebindRepair(db as any, pid)
  check("UNDO: applied == classified wrong", res.applied, census.wrong)
  for (const k of undoWrongKeys) {
    check(`UNDO: ${k} target cleared`, targetOf(k), null)
    check(`UNDO: ${k} carries the withdrawn policy`, metaOf(k).bindingPolicy, WRONG_REBIND_POLICY)
    check(`UNDO: ${k} has bindingBasis removed`, metaOf(k).bindingBasis, undefined)
    check(`UNDO: ${k} has is_cross_file cleared to 0`, crossFileOf2(k), 0)
    const rc = metaOf(k).reasonCode
    check(`UNDO: ${k} names its reason`, typeof rc === "string" && rc.length > 0, true)
  }
  check("UNDO: pos_bare (sound) still bound", targetOf("pos_bare") !== null, true)
  check("UNDO: pos_xtest (admissible) still bound", targetOf("pos_xtest") !== null, true)
  check("UNDO: pos_xtest keeps rebind policy", metaOf("pos_xtest").bindingPolicy, GO_SAME_PACKAGE_REBIND_POLICY)
  check("UNDO: re-classify finds 0 wrong", classifyWrongRebinds(db as any, pid).wrong, 0)
  check("UNDO: second apply is a no-op", applyWrongRebindRepair(db as any, pid).applied, 0)
}

console.log("")
console.log(failures === 0 ? "RESULT: PASS" : `RESULT: FAIL — ${failures} assertion(s)`)
db.close()
process.exit(failures === 0 ? 0 : 1)
