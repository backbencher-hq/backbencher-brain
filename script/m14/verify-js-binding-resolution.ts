/**
 * JS BINDING RESOLUTION — the gate for `src/ast/binding-resolution.ts`.
 *
 * WHAT IT PINS. A bare-name edge target (`parse`, `cubicOut`) is resolved by the name
 * strategies, and the authoritative name pass ALWAYS produces an answer — ranked same-file,
 * then same-language, then lowest id. A same-named symbol in the wrong file therefore looks
 * exactly like the right one, and two of this lane's own instruments can see the population:
 * 2,581 rows on `packages/svelte/src` name a symbol their file IMPORTS from a module that
 * declares it (`script/m14/javascript-import-decidability.ts`).
 *
 * The pass being gated reads the row's own import statement, which is the one piece of
 * evidence that makes a bare leaf exact. Two layers are asserted here, because they fail
 * differently:
 *
 *   A. THE PLANNER, as a pure function — every gate and every refusal, case by case, with
 *      no database and no indexer involved.
 *   B. THE INDEX, end to end — a three-file project with a deliberate DECOY (`other/util.js`
 *      declares the same `parse` the importing file does not import), indexed through
 *      `indexProjectParallel`, read back from sqlite. A pass that is wired but decides
 *      nothing looks identical to a pass that is not wired at all; only B distinguishes
 *      them.
 *
 *   bun run script/m14/verify-js-binding-resolution.ts
 *   exit 0 = every case holds; exit 1 = at least one failed (prints which)
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import {
  planBindingResolutions,
  type BindingIndex,
  type BindingRow,
} from "../../src/ast/binding-resolution"

let failed = 0
// The count is taken from the checks that actually RAN, not from a literal: this gate's
// summary line read "32 of 32" while 33 checks executed (A1–A20 planner, B1–B13 store),
// which is the same class of defect the gate exists to catch one layer down.
let total = 0
const check = (label: string, got: unknown, want: unknown) => {
  total++
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`)
}

// ───────────────────────── A. THE PLANNER, PURE ─────────────────────────
//
// Files: importer.js imports from ./lib/parse.js; decoy.js declares the same name.
const index = (): BindingIndex => ({
  filePath: new Map([["Fimp", "src/importer.js"], ["Flib", "src/lib/parse.js"], ["Fdec", "src/lib/decoy.js"]]),
  fileIdByPath: new Map([["src/importer.js", "Fimp"], ["src/lib/parse.js", "Flib"], ["src/lib/decoy.js", "Fdec"]]),
  symbolsByFile: new Map([
    ["Fimp", new Map([["run", ["Simp_run"]]])],
    ["Flib", new Map([["parse", ["Slib_parse"]], ["helper", ["Slib_helper"]]])],
    ["Fdec", new Map([["parse", ["Sdec_parse"]]])],
  ]),
  symbolFile: new Map([["Simp_run", "Fimp"], ["Slib_parse", "Flib"], ["Slib_helper", "Flib"], ["Sdec_parse", "Fdec"]]),
  importsByFile: new Map([
    ["Fimp", [
      { module: "./lib/parse.js", local: "parse", declared: "parse", kind: "named" },
      { module: "./lib/parse.js", local: "p", declared: "parse", kind: "named" },
      { module: "./lib/parse.js", local: "ns", declared: "*", kind: "namespace" },
    ]],
  ]),
  exportsByFile: new Map([
    ["Flib", new Set(["parse", "helper"])],
    ["Fdec", new Set(["parse"])],
  ]),
  // A barrel file: declares NOTHING it publishes, and its clause names `./parse.js`.
  reexportsByFile: new Map([
    ["Fbar", new Map([["reparse", [{ module: "./parse.js", declared: "parse" }]]])],
  ]),
  starsByFile: new Map(),
})

const row = (over: Partial<BindingRow>): BindingRow => ({
  id: "R1", type: "calls", target_external: "parse", currentTarget: null,
  sourceFileId: "Fimp", sourceParams: null, calleeExpression: null, ...over,
})

const plan = (rows: BindingRow[]) => planBindingResolutions(rows, index())

check("A1. a bare name the file IMPORTS resolves to that module's symbol",
  plan([row({})]).map((p) => [p.symbolId, p.via]), [["Slib_parse", "import-binding"]])

check("A2. the DECOY in another file never wins (the name pass could pick it)",
  plan([row({ currentTarget: "Sdec_parse" })]).map((p) => p.symbolId), ["Slib_parse"])

check("A3. an ALIAS resolves by the DECLARED name (`{ parse as p }` -> parse)",
  plan([row({ target_external: "p" })]).map((p) => [p.symbolId, p.via]), [["Slib_parse", "import-alias"]])

check("A4. a NAMESPACE member resolves through the receiver",
  plan([row({ target_external: "helper", calleeExpression: "ns.helper" })]).map((p) => [p.symbolId, p.via]),
  [["Slib_helper", "import-namespace"]])

check("A5. REFUSED — the row's own file declares the name (that IS the answer)",
  plan([row({ target_external: "run", sourceFileId: "Fimp" })]), [])

check("A6. DETACHED — the name is a PARAMETER of the row's own source symbol",
  plan([row({ sourceParams: JSON.stringify(["parse", "b"]), currentTarget: "Sdec_parse" })]).map((p) => [p.symbolId, p.via]),
  [[null, "shadowed-local-binding"]])

check("A7. REFUSED — the module is not in the project",
  plan([row({ target_external: "nope" })]), [])

check("A8. REFUSED — a dotted target belongs to the qualified-name strategy",
  plan([row({ target_external: "obj.parse" })]), [])

check("A9. REFUSED — a `module:item` target belongs to the import resolver",
  plan([row({ target_external: "./m.js:parse" })]), [])

check("A10. REFUSED — a structural label (`contains` is pinned to its own line)",
  plan([row({ type: "contains" })]), [])

check("A11. REFUSED — two modules bind the same local name (ambiguous by construction)",
  planBindingResolutions([row({})], {
    ...index(),
    importsByFile: new Map([["Fimp", [
      { module: "./lib/parse.js", local: "parse", declared: "parse", kind: "named" },
      { module: "./other/parse.js", local: "parse", declared: "parse", kind: "named" },
    ]]]),
  }), [])

check("A12. REFUSED — the module declares the name but does NOT export it",
  planBindingResolutions([row({ target_external: "hidden" })], {
    ...index(),
    symbolsByFile: new Map([
      ["Fimp", new Map([["run", ["Simp_run"]]])],
      ["Flib", new Map([["hidden", ["Slib_hidden"]]])],
    ]),
    importsByFile: new Map([["Fimp", [{ module: "./lib/parse.js", local: "hidden", declared: "hidden", kind: "named" }]]]),
  }), [])

check("A13. REFUSED — a row with no source file at all cannot name an importer",
  plan([row({ sourceFileId: null })]), [])

// ── A14–A20: THE RE-EXPORT CHAIN ────────────────────────────────────────────────────────
//
// A barrel publishes names it does not declare. The import route alone must refuse those
// (the module does not declare the name), and the chain answers them from the barrel's own
// clause. Files: Fbar (`export { parse as reparse } from './parse.js'`), Fbar2 (two hops),
// Fcyc1/Fcyc2 (a cycle), Famb (two clauses for one name), Fext (a clause into a package).
const barrelIndex = (over: Partial<BindingIndex> = {}) => ({
  ...index(),
  filePath: new Map([
    ["Fimp", "src/importer.js"], ["Flib", "src/lib/parse.js"], ["Fdec", "src/lib/decoy.js"],
    ["Fbar", "src/lib/barrel.js"], ["Fbar2", "src/lib/barrel2.js"],
  ]),
  fileIdByPath: new Map([
    ["src/importer.js", "Fimp"], ["src/lib/parse.js", "Flib"], ["src/lib/decoy.js", "Fdec"],
    ["src/lib/barrel.js", "Fbar"], ["src/lib/barrel2.js", "Fbar2"],
  ]),
  symbolsByFile: new Map([
    ["Fimp", new Map([["run", ["Simp_run"]]])],
    ["Flib", new Map([["parse", ["Slib_parse"]], ["helper", ["Slib_helper"]]])],
    ["Fdec", new Map([["parse", ["Sdec_parse"]]])],
  ]),
  exportsByFile: new Map([
    ["Flib", new Set(["parse", "helper"])],
    ["Fdec", new Set(["parse"])],
    ["Fbar", new Set(["reparse"])],
    ["Fbar2", new Set(["reparse"])],
  ]),
  importsByFile: new Map([["Fimp", [{ module: "./lib/barrel.js", local: "reparse", declared: "reparse", kind: "named" }]]]),
  reexportsByFile: new Map([
    ["Fbar", new Map([["reparse", [{ module: "./parse.js", declared: "parse" }]]])],
    // TWO HOPS: barrel2 -> barrel, barrel -> parse.
    ["Fbar2", new Map([["reparse", [{ module: "./barrel.js", declared: "reparse" }]]])],
  ]),
  starsByFile: new Map(),
  ...over,
})

check("A14. a name the module RE-EXPORTS resolves through its own clause",
  planBindingResolutions([row({ target_external: "reparse" })], barrelIndex()).map((p) => [p.symbolId, p.via]),
  [["Slib_parse", "import-reexport"]])

check("A15. a TWO-HOP chain resolves to the declaring module",
  planBindingResolutions([
    row({ target_external: "reparse" }),
  ], barrelIndex({
    importsByFile: new Map([["Fimp", [{ module: "./lib/barrel2.js", local: "reparse", declared: "reparse", kind: "named" }]]]),
  })).map((p) => [p.symbolId, p.via]),
  [["Slib_parse", "import-reexport"]])

check("A16. a re-export CYCLE terminates with no answer (no recursion, no guess)",
  planBindingResolutions([row({ target_external: "a" })], barrelIndex({
    reexportsByFile: new Map([
      ["Fbar", new Map([["a", [{ module: "./barrel2.js", declared: "b" }]]])],
      ["Fbar2", new Map([["b", [{ module: "./barrel.js", declared: "a" }]]])],
    ]),
    importsByFile: new Map([["Fimp", [{ module: "./lib/barrel.js", local: "a", declared: "a", kind: "named" }]]]),
    exportsByFile: new Map([["Fbar", new Set(["a"])]]),
  })), [])

check("A17. an `exports` EDGE that publishes a re-export is re-targeted at the declarer",
  planBindingResolutions([
    row({ id: "X1", type: "exports", target_external: "reparse", sourceFileId: "Fbar", currentTarget: "Sdec_parse" }),
  ], barrelIndex()).map((p) => [p.symbolId, p.via]),
  [["Slib_parse", "reexport-chain"]])

check("A18. REFUSED — two clauses publish the same name from different modules",
  planBindingResolutions([row({ target_external: "reparse" })], barrelIndex({
    reexportsByFile: new Map([["Fbar", new Map([
      ["reparse", [{ module: "./parse.js", declared: "parse" }, { module: "./decoy.js", declared: "parse" }]],
    ])]]),
  })), [])

check("A19. REFUSED — a clause into a module that is not in the project",
  planBindingResolutions([row({ target_external: "reparse" })], barrelIndex({
    reexportsByFile: new Map([["Fbar", new Map([["reparse", [{ module: "some-package", declared: "parse" }]]])]]),
  })), [])

check("A20. REFUSED — the barrel does not publish the name at all",
  planBindingResolutions([row({ target_external: "nowhere" })], barrelIndex({
    importsByFile: new Map([["Fimp", [{ module: "./lib/barrel.js", local: "nowhere", declared: "nowhere", kind: "named" }]]]),
  })), [])

// ── A21–A28: THE STAR REDISTRIBUTION ─────────────────────────────────────────────────────
//
// `export * from './parse.js'` publishes names the barrel never writes, so there is no
// clause to file them under — the STATEMENT is the evidence. The eight cases below are the
// route, its two refusals that come from the language rather than from a policy (ambiguity,
// and `default`), and the two precedence rules (a named clause shadows a star; a star
// source outside the project is not evidence).
const starIndex = (over: Partial<BindingIndex> = {}): BindingIndex => ({
  filePath: new Map([
    ["Fimp", "src/importer.js"], ["Fstar", "src/lib/star.js"], ["Fstar2", "src/lib/star2.js"],
    ["Fparse", "src/lib/parse.js"], ["Fdec", "src/lib/decoy.js"],
  ]),
  fileIdByPath: new Map([
    ["src/importer.js", "Fimp"], ["src/lib/star.js", "Fstar"], ["src/lib/star2.js", "Fstar2"],
    ["src/lib/parse.js", "Fparse"], ["src/lib/decoy.js", "Fdec"],
  ]),
  symbolsByFile: new Map([
    ["Fimp", new Map([["run", ["Simp_run"]]])],
    ["Fparse", new Map([["parse", ["Sparse_parse"]], ["helper", ["Sparse_helper"]], ["default", ["Sparse_default"]]])],
    ["Fdec", new Map([["parse", ["Sdec_parse"]]])],
  ]),
  symbolFile: new Map([
    ["Simp_run", "Fimp"], ["Sparse_parse", "Fparse"], ["Sparse_helper", "Fparse"],
    ["Sparse_default", "Fparse"], ["Sdec_parse", "Fdec"],
  ]),
  importsByFile: new Map([["Fimp", [
    { module: "./lib/star.js", local: "parse", declared: "parse", kind: "named" },
    { module: "./lib/star.js", local: "sn", declared: "*", kind: "namespace" },
    { module: "./lib/star.js", local: "default", declared: "default", kind: "named" },
  ]]]),
  exportsByFile: new Map([["Fparse", new Set(["parse", "helper"])]]),
  reexportsByFile: new Map(),
  starsByFile: new Map([["Fstar", ["./parse.js"]]]),
  ...over,
})

check("A21. a name the barrel REDISTRIBUTES (`export *`) resolves to the declarer",
  planBindingResolutions([row({ target_external: "parse" })], starIndex()).map((p) => [p.symbolId, p.via]),
  [["Sparse_parse", "import-star"]])

check("A22. a NAMESPACE member of a star barrel resolves through the same route",
  planBindingResolutions([row({ target_external: "helper", calleeExpression: "sn.helper" })], starIndex()).map((p) => [p.symbolId, p.via]),
  [["Sparse_helper", "import-star"]])

check("A23. REFUSED — two star sources both declare the name (ambiguous, and the language agrees)",
  planBindingResolutions([row({ target_external: "parse" })], starIndex({
    starsByFile: new Map([["Fstar", ["./parse.js", "./decoy.js"]]]),
  })), [])

check("A24. two star sources naming the SAME declaration still answer it (union by symbol)",
  planBindingResolutions([row({ target_external: "parse" })], starIndex({
    starsByFile: new Map([["Fstar", ["./parse.js", "./lib/parse.js"]]]),
  })).map((p) => [p.symbolId, p.via]),
  [["Sparse_parse", "import-star"]])

check("A25. REFUSED — `export *` never redistributes the DEFAULT binding",
  planBindingResolutions([row({ target_external: "default" })], starIndex()), [])

check("A25b. CONTROL — the same name through a NAMED clause does resolve (so A25 is the star rule)",
  planBindingResolutions([row({ target_external: "default" })], starIndex({
    reexportsByFile: new Map([["Fstar", new Map([["default", [{ module: "./parse.js", declared: "default" }]]])]]),
    exportsByFile: new Map([["Fstar", new Set(["default"])]]),
  })).map((p) => [p.symbolId, p.via]),
  [["Sparse_default", "import-reexport"]])

check("A26. a NAMED clause SHADOWS a star for the same name (the clause answer wins)",
  planBindingResolutions([row({ target_external: "parse" })], starIndex({
    starsByFile: new Map([["Fstar", ["./decoy.js"]]]),
    reexportsByFile: new Map([["Fstar", new Map([["parse", [{ module: "./parse.js", declared: "parse" }]]])]]),
    exportsByFile: new Map([["Fstar", new Set(["parse"])]]),
  })).map((p) => [p.symbolId, p.via]),
  [["Sparse_parse", "import-reexport"]])

check("A27. REFUSED — a star source outside the project is not evidence",
  planBindingResolutions([row({ target_external: "parse" })], starIndex({
    starsByFile: new Map([["Fstar", ["some-package"]]]),
  })), [])

check("A28. a TWO-HOP star chain (star -> star -> declaration) resolves",
  planBindingResolutions([row({ target_external: "parse" })], starIndex({
    starsByFile: new Map([["Fstar", ["./star2.js"]], ["Fstar2", ["./parse.js"]]]),
  })).map((p) => [p.symbolId, p.via]),
  [["Sparse_parse", "import-star"]])

// ───────────────────────── B. THE INDEX, END TO END ─────────────────────────
const workdir = fs.mkdtempSync(path.join(os.tmpdir(), "bb-binding-res-"))
const projDir = path.join(workdir, "proj")
const dataDir = path.join(workdir, "data")
fs.mkdirSync(path.join(projDir, "lib"), { recursive: true })
fs.mkdirSync(dataDir, { recursive: true })
process.env.BB_DATA_DIR = dataDir

// The DECOY: same function name, a different module. `importer.js` does not import it.
fs.writeFileSync(path.join(projDir, "lib", "decoy.js"), "export function parse() { return 'decoy' }\n")
fs.writeFileSync(path.join(projDir, "lib", "parse.js"), [
  "export function parse() { return 'real' }",
  "export function helper() { return 'helper' }",
  "",
].join("\n"))
// THE BARRELS. Neither declares anything it publishes: one clause renames, one keeps the
// name, and the second barrel reaches the first — so a consumer of barrel2 needs a two-hop
// chain. The decoy above (`lib/decoy.js` also declares `parse`) is what the name pass picks
// for `reparse` if the chain is not followed.
fs.writeFileSync(path.join(projDir, "lib", "barrel.js"), [
  "export { parse as reparse, helper } from './parse.js'",
  "",
].join("\n"))
fs.writeFileSync(path.join(projDir, "lib", "barrel2.js"), [
  "export { reparse as deep } from './barrel.js'",
  "",
].join("\n"))
// THE STAR FORMS. `star.js` REDISTRIBUTES every member of parse.js and writes no name, so
// no clause can be filed for it; `star2.js` reaches the declaration through two stars; and
// `nstar.js` is the OTHER star form, which binds `ns` and redistributes nothing at all.
fs.writeFileSync(path.join(projDir, "lib", "star.js"), "export * from './parse.js'\n")
fs.writeFileSync(path.join(projDir, "lib", "star2.js"), "export * from './star.js'\n")
fs.writeFileSync(path.join(projDir, "lib", "nstar.js"), "export * as ns from './parse.js'\n")
// The MULTI-MEMBER clause is not decoration: `{ helper, parse as p2 }` is the shape whose
// second and later bindings were silently dropped by the store (one row per statement, the
// last member winning), and a dropped binding is a binding no resolver can read.
fs.writeFileSync(path.join(projDir, "importer.js"), [
  "import { parse } from './lib/parse.js'",
  "import { parse as aliased } from './lib/parse.js'",
  "import * as ns from './lib/parse.js'",
  "import { helper, parse as p2 } from './lib/parse.js'",
  "import { reparse, helper as h2 } from './lib/barrel.js'",
  "import { deep } from './lib/barrel2.js'",
  "import { parse as viaStarImport } from './lib/star.js'",
  "import { parse as viaDeepStarImport } from './lib/star2.js'",
  "",
  "export function run() { return parse() }",
  "export function viaAlias() { return aliased() }",
  "export function viaNamespace() { return ns.helper() }",
  "export function viaMulti() { return helper() + p2() }",
  "export function viaBarrel() { return reparse() }",
  "export function viaBarrelSameName() { return h2() }",
  "export function viaChain() { return deep() }",
  "export function viaStar() { return viaStarImport() }",
  "export function viaDeepStar() { return viaDeepStarImport() }",
  // A PARAMETER named `parse` shadows the import: the call below is NOT the imported
  // function, and the name pass will have attached some other file's `parse` to it.
  "export function shadowed(parse) { return parse() }",
  // A MEMBER CALL whose LEAF happens to be an imported name: `holder.parse()` is a call on
  // the receiver `holder`, NOT a reference to the imported bare `parse`. The analyzer puts
  // only the leaf in `target_external` and the receiver in `metadata.calleeExpression`; the
  // import route must not join a receiver-carrying row to the imported bare symbol (JA-B02).
  "export function memberCall(holder) { return holder.parse() }",
  "",
].join("\n"))

// The NEGATIVE CONTROL, and the code in it is ILLEGAL ON PURPOSE: `export * as ns`
// publishes `ns` and nothing else, so `./lib/nstar.js` exports no `helper`. A resolver that
// filed the namespace form as a REDISTRIBUTION would land this call on `parse.js:helper`,
// and that edge would be invented rather than derived — which is exactly what the
// `starForm` discriminator exists to prevent, and what B17 asserts.
// The imported name is ALIASED (`helper as notHelper`) on purpose: the raw target is then a
// name NO file in the project declares, so the name-across-the-project strategies leave it
// detached and the only way this row could acquire a target is the wrong star route. With the
// plain name the name pass would resolve `helper` to `parse.js:helper` by uniqueness, and the
// check would pass or fail for a reason that has nothing to do with the discriminator.
fs.writeFileSync(path.join(projDir, "nsconsumer.js"), [
  "import { helper as notHelper } from './lib/nstar.js'",
  "",
  "export function viaInventedStar() { return notHelper() }",
  "",
].join("\n"))

// ── JA-067 (2026-12-31): a DOTTED target through an import-bound receiver ──────────────────
// `extends ns.Base` publishes `ns.Base`; before the dotted route the name passes bound the LEAF
// `Base` to an unrelated declaration in another file. `lib/base.js` exports Base; `lib/decoy.js`
// also declares a Base (the wrong leaf). A dotted target through a module that does NOT publish
// the member is detached with policy `refused-dotted-receiver-not-exported`.
fs.writeFileSync(path.join(projDir, "lib", "base.js"), "export class Base {}\n")
fs.writeFileSync(path.join(projDir, "lib", "basebarrel.js"), "export * from './base.js'\n")
fs.appendFileSync(path.join(projDir, "lib", "decoy.js"), "export class Base { constructor() { this.decoy = 1 } }\nexport class Nope {}\n")
fs.writeFileSync(path.join(projDir, "dotted.js"), [
  "import * as ns from './lib/base.js'",
  "import * as nb from './lib/basebarrel.js'",
  "export class Derived extends ns.Base {}",
  "export class ViaBarrel extends nb.Base {}",
  "export class Missing extends ns.Nope {}",
  "",
].join("\n"))

// JA-067 extension: a member DECORATOR (`@deco.name()`) publishes a dotted target too.
fs.appendFileSync(path.join(projDir, "lib", "base.js"), "export function decoName() { return 1 }\nexport function mixMe() { return 2 }\n")
fs.writeFileSync(path.join(projDir, "mixing.js"), [
  "import * as ns from './lib/base.js'",
  "export class Mixed extends ns.MixBase.mix(ns.mixMe) {}",
  "",
].join("\n"))
fs.writeFileSync(path.join(projDir, "decorated.js"), [
  "import * as deco from './lib/base.js'",
  "export class Deco {",
  "  @deco.decoName",
  "  m() {}",
  "}",
  "",
].join("\n"))

// ── JA-067 (2026-12-31, default-import semantics): a DEFAULT import binds the DEFAULT EXPORT
// VALUE, not the module namespace. `import Utils from './lib/defnamed.js'; Utils.Base` is a
// property read on the default value: with `export default class Utils{}` + `export class
// Base{}` there is NO `Base` property, so the dotted target MUST detach (the namespace arm
// once bound it to the NAMED export `lib/defnamed.js:Base` — ES-wrong). The default-value
// member shapes that DO exist must still resolve: a class's static member (`static Base`)
// and an object-literal default member (`export default { Base }`).
fs.writeFileSync(path.join(projDir, "lib", "defnamed.js"), [
  "export default class Utils { }",
  "export class Base { hello() { return 1 } }",
  "",
].join("\n"))
fs.writeFileSync(path.join(projDir, "lib", "defstatic.js"), [
  "export default class Utils { static Base = class B { } }",
  "",
].join("\n"))
// NOTE the shape: `export default { Base() {} }` (a method on the default object literal).
// `export default { Base: class Base {} }` emits NO `Base` symbol at all — the analyzer records
// only the inner class's method — so that shape cannot be asserted here; the member the store
// can see is the object-literal METHOD.
fs.writeFileSync(path.join(projDir, "lib", "defobj.js"), [
  "export default { Base() { return 1 } }",
  "",
].join("\n"))
fs.writeFileSync(path.join(projDir, "defdotted.js"), [
  "import Utils from './lib/defnamed.js'",
  "import St from './lib/defstatic.js'",
  "import obj from './lib/defobj.js'",
  "export class DefNamed extends Utils.Base {}",
  "export class DefStatic extends St.Base {}",
  "export class DefObj extends obj.Base {}",
  "",
].join("\n"))

// B26/B27 (wave-4 extension): a NAMED-import receiver (`import { ns as n2 }`; `n2.Deep` reads a
// member of the imported OBJECT) and a MULTI-SEGMENT namespace path (`top.ns.Deep`) resolve
// through the module's member evidence — and a decoy leaf of the same name is NOT chosen.
// Reachable shapes only: an OBJECT-LITERAL METHOD member (`{ Deep() {} }`) is symbolized and
// owned by the object (`memberOwner`), and a STATIC CLASS FIELD (`static Bar`) is a property
// owned by the class. A class-expression VALUE on an object property publishes no symbol, so it
// cannot be asserted (the route detaches it honestly).
fs.writeFileSync(path.join(projDir, "lib", "objmod.js"), [
  "export const ns = { Inner() { return 1 } }",
  "export class Utils { static Bar = class Bar {} }",
  "export class Base {}",
].join("\n"))
fs.writeFileSync(path.join(projDir, "lib", "objdecoy.js"), "export class Inner {}\nexport class Bar {}\n")
fs.writeFileSync(path.join(projDir, "namedrecv.js"), [
  "import { ns as n2 } from './lib/objmod.js'",
  "import { Utils } from './lib/objmod.js'",
  "export class ByNamed extends n2.Inner {}",
  "export class ByStatic extends Utils.Bar {}",
  "",
].join("\n"))
fs.writeFileSync(path.join(projDir, "deepns.js"), [
  "import * as top from './lib/objmod.js'",
  "export class ByDeep extends top.ns.Inner {}",
  "",
].join("\n"))

// B28/B29 (wave-5): a `uses` MEMBER READ through an import binding (`ns.value`, `ns.obj.run`)
// records `receiverPath` at emission; the planner synthesises `receiver.leaf` from it and the
// namespace route resolves the read — or the chain — through the module. Without this the read
// stayed `withdrawn-unproven-receiver` even though the member call resolved.
// Reachable shapes only: the object-literal METHOD (`run(){}`) is a symbolized owned member, so
// the chain route can resolve it. A property VALUE (`alpha: 3`) publishes no symbol at all.
fs.writeFileSync(path.join(projDir, "lib", "readmod.js"), [
  "export const value = 1",
  "export const obj = { run() { return 2 } }",
  "",
].join("\n"))
fs.writeFileSync(path.join(projDir, "useread.js"), [
  "import * as ns from './lib/readmod.js'",
  "export function readValue() { return ns.value }",
  "export function readNested() { return ns.obj.run }",
  "",
].join("\n"))

const { getProjectId } = await import(path.join(process.cwd(), "src/cli/index.ts"))
const { indexProjectParallel } = await import(path.join(process.cwd(), "src/ast/parallel-indexer.ts"))
const { BrainDatabase } = await import(path.join(process.cwd(), "src/brain/database.ts"))
const pid = (getProjectId as any)(projDir)
await indexProjectParallel(pid, projDir, { onProgress: () => {} } as any)

const raw: any = await (BrainDatabase as any).getRawInstance(pid)
// NOTE ON THE LOOKUP. A `calls` row written for a call INSIDE a function carries its
// importer on `source_symbol_id` — `source_external` is empty for it (the first version of
// this gate matched on `source_external` and therefore matched NOTHING, reporting the pass
// as broken while the store was in fact being corrected). The rows that DO carry a file
// spelling on the source side are the module-level ones (`exports`), so both are read here.
const landed = raw.prepare(
  `SELECT r.relationship_type AS t, ss.name AS sourceSymbol, r.source_external AS src,
          r.target_external AS tgt, tf.relative_path AS file, ts.name AS symbol
     FROM brain_relationship r
     LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
     LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
     LEFT JOIN brain_file tf ON tf.id = ts.file_id`,
).all() as any[]
/** The `calls` row whose source symbol is `srcSym` and whose target spells `tgt`. */
const callRow = (srcSym: string, tgt: string) =>
  landed.find((r: any) => String(r.t) === "calls" && String(r.sourceSymbol) === srcSym && String(r.tgt) === tgt)
const where = (r: any) => [r?.file ?? null, r?.symbol ?? null]

check("B1. `run` -> parse lands on the IMPORTED module's parse, not the decoy's",
  where(callRow("run", "parse")), ["lib/parse.js", "parse"])
check("B2. the aliased call lands on the DECLARED symbol (`aliased` -> parse.js:parse)",
  where(callRow("viaAlias", "aliased")), ["lib/parse.js", "parse"])
check("B3. the namespace member lands on the module's symbol (`ns.helper`)",
  where(callRow("viaNamespace", "helper")), ["lib/parse.js", "helper"])

// The export surface is a published fact in its own right (`bb_graph` on the module shows
// it), so it is asserted per row: every export edge must name the symbol declared by the
// file its own source spelling names. Before the pass, BOTH `parse` export rows pointed at
// lib/decoy.js — so lib/parse.js was recorded as not exporting the function it declares.
const exportRows = landed.filter((r: any) => String(r.t) === "exports")
// Which file declares which name, read from the store — needed to tell a LOCAL export
// (must land on its own file's symbol) from a RE-EXPORT (must land on another file's).
const declaredByFile = new Map<string, Set<string>>()
for (const s of raw.prepare(
  `SELECT f.relative_path AS p, s.name AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id`,
).all() as any[]) {
  const set = declaredByFile.get(String(s.p)) ?? new Set<string>()
  set.add(String(s.n))
  declaredByFile.set(String(s.p), set)
}
// A LOCAL export lands on the symbol its own file declares. A RE-EXPORT may not claim a
// symbol in its own file at all (it declares none), and must land on a symbol in a DIFFERENT
// file — the one its clause names, asserted concretely by B12.
check("B4. every export edge is consistent with its own file (local lands on local, re-export leaves)",
  exportRows
    .map((r: any) => {
      const landedInSource = String(r.file) === String(r.src)
      // A `default` export is a LOCAL export published under the reserved name `default`: the
      // declaration it lands on lives in its OWN file (`export default class Utils{}` ->
      // `Utils`, `export default { Base(){} }` -> the object-literal member). It is never a
      // re-export, so the `declaredByFile` name test (which cannot see the reserved spelling)
      // must not classify it as one. An UNRESOLVED default export (no landed file — the
      // anonymous default object literal names no symbol of its own) is simply unbound, not a
      // cross-file claim; only a default export that landed in ANOTHER file breaks the rule.
      // (JA-067 default-import gate arms B24/B25.)
      const isDefault = String(r.tgt) === "default"
      if (isDefault) {
        return r.file !== null && r.file !== undefined && !landedInSource
          ? `${r.src} -> ${r.tgt} @ ${r.file} (default export left its file)`
          : null
      }
      const local = declaredByFile.get(String(r.src))?.has(String(r.tgt)) ?? false
      if (local) return landedInSource ? null : `${r.src} -> ${r.tgt} @ ${r.file} (local export left its file)`
      return landedInSource ? `${r.src} -> ${r.tgt} (re-export claims a local symbol)` : null
    })
    .filter(Boolean),
  [])
check("B12. a barrel's re-export row lands on the declaring module, aliased and same-name",
  exportRows.filter((r: any) => String(r.src) === "lib/barrel.js")
    .map((r: any) => `${r.tgt} @ ${r.file}`)
    .sort(),
  ["helper @ lib/parse.js", "reparse @ lib/parse.js"])
check("B5. the export surface of lib/parse.js holds both names it declares",
  exportRows.filter((r: any) => String(r.src) === "lib/parse.js").map((r: any) => String(r.tgt)).sort(),
  ["helper", "parse"])
check("B6. no edge anywhere still points at the decoy except the decoy's own export",
  landed.filter((r: any) => String(r.file) === "lib/decoy.js" && String(r.tgt) === "parse" && String(r.t) !== "exports").length,
  0)

// The import TABLE, not the edges: a resolver can only use a binding the store recorded.
// Before the id was keyed on the imported name, this read back `['ns', 'p2']` — the last
// member of each of the two multi-member clauses — for a file that writes five bindings.
// THE EFFECTIVE BINDING of a clause: an unaliased import binds its DECLARED name and stores
// `imported_as = NULL` (pinned by verify-import-alias.ts), so read `COALESCE(imported_as,
// imported_name)` — the name a consumer uses (`usedName = imported_as || imported_name`).
const bindings = (raw.prepare(
  `SELECT COALESCE(imported_as, imported_name) AS as_, import_type AS t FROM brain_import WHERE file_id = ? ORDER BY COALESCE(imported_as, imported_name)`,
).all(`${pid}:importer.js`) as any[]).map((r: any) => `${r.as_}:${r.t}`)
check("B7. EVERY binding of every clause is stored (ten, across eight clauses and two barrels)",
  bindings,
  ["aliased:named", "deep:named", "h2:named", "helper:named", "ns:namespace", "p2:named", "parse:named", "reparse:named", "viaDeepStarImport:named", "viaStarImport:named"])
check("B8. a call through the SECOND member of a multi-member clause lands correctly",
  [where(callRow("viaMulti", "helper")), where(callRow("viaMulti", "p2"))],
  [["lib/parse.js", "helper"], ["lib/parse.js", "parse"]])
// The shadowed call must be CLEARED, not left on whatever same-named symbol the name pass
// chose and not "corrected" onto the import it is shadowed from. Either of those is a
// confident lie about a name that is a local parameter.
const shadowRow = landed.find((r: any) => String(r.sourceSymbol) === "shadowed" && String(r.tgt) === "parse")
check("B9. a SHADOWED name is detached, not attached to the import or to a namesake",
  [shadowRow ? where(shadowRow) : "row missing"], [[null, null]])

// THE CHAIN, end to end: a consumer of a barrel lands on the module that DECLARES the name,
// never on the decoy that merely shares it.
check("B10. a call through a RENAMED re-export lands on the declarer (`reparse` -> parse.js:parse)",
  where(callRow("viaBarrel", "reparse")), ["lib/parse.js", "parse"])
check("B11. a call through a SAME-NAME re-export lands on the declarer (`h2` -> parse.js:helper)",
  where(callRow("viaBarrelSameName", "h2")), ["lib/parse.js", "helper"])
check("B13. a call through a TWO-HOP chain lands on the declarer (`deep` -> parse.js:parse)",
  where(callRow("viaChain", "deep")), ["lib/parse.js", "parse"])

// ── B14–B17: THE STAR ROUTE, END TO END ─────────────────────────────────────────────────
const nsFormRow: any = raw.prepare(
  `SELECT i.imported_as, i.import_type, i.imported_name
     FROM brain_import i JOIN brain_file f ON f.id = i.file_id
    WHERE f.relative_path = 'lib/nstar.js'`,
).get()

check("B14. a call through a BARREL THAT WRITES NO NAME (`export *`) lands on the declarer",
  where(callRow("viaStar", "viaStarImport")), ["lib/parse.js", "parse"])

check("B15. a TWO-HOP star chain (star -> star -> declaration) lands on the declarer",
  where(callRow("viaDeepStar", "viaDeepStarImport")), ["lib/parse.js", "parse"])

check("B16. `export * as ns` records the BINDING that statement creates (it had no row at all)",
  [nsFormRow?.imported_as, nsFormRow?.import_type], ["ns", "namespace"])

check("B17. REFUSED — the NAMESPACE form is not a redistribution (no invented edge)",
  where(callRow("viaInventedStar", "notHelper")), [null, null])

// JA-B02 (2026-12-26): a MEMBER CALL is not a bare reference. `holder.parse()` goes through
// a receiver; the import of `parse` says nothing about it, and binding the leaf to the
// imported symbol is a wrong edge. The row stays NULL (the analyzer withdrew the untyped
// receiver, and the withdrawal is the honest disposition).
check("B18. REFUSED — a MEMBER call (`holder.parse()`) does not bind to the imported bare name",
  where(callRow("memberCall", "parse")), [null, null])

// ── B19–B21: JA-067, the dotted target through an import-bound receiver ───────────────────
const dottedRow = (from: string, tgt: string) =>
  landed.find((r: any) => String(r.t) === "extends" && String(r.sourceSymbol) === from && String(r.tgt) === tgt)
const dottedPolicy = (from: string) => {
  const row = raw.prepare(
    `SELECT json_extract(r.metadata, '$.bindingPolicy') AS bp, r.target_symbol_id AS tid
       FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'extends' AND ss.name = ?`,
  ).get(pid, from) as any
  return row
}
check("B19. `extends ns.Base` through a namespace import lands on the IMPORTED module's Base, not the decoy's",
  where(dottedRow("Derived", "ns.Base")), ["lib/base.js", "Base"])
check("B20. `extends nb.Base` through a STAR barrel lands on the module that declares Base",
  where(dottedRow("ViaBarrel", "nb.Base")), ["lib/base.js", "Base"])
{
  const miss = dottedPolicy("Missing")
  check("B21. a dotted target the module does NOT publish is DETACHED (policy refused-dotted-receiver-not-exported)",
    [miss?.tid ?? null, miss?.bp ?? null], [null, "refused-dotted-receiver-not-exported"])
}

// B24/B25 (JA-067 default-import semantics): a default import binds the DEFAULT VALUE, not the
// module namespace. `import Utils from './lib/defnamed.js'; Utils.Base` cannot reach the NAMED
// export `Base` — it must detach, not bind the namesake; but a member ON the default value
// (a class's static member, an object-literal default member) IS reachable and resolves.
check("B24. a default import's dotted member cannot reach a NAMED export — detached, never bound to the namesake",
  where(dottedRow("DefNamed", "Utils.Base")), [null, null])
check("B25. a dotted member that IS on the default export value resolves (static member / object-literal default)",
  [where(dottedRow("DefStatic", "St.Base")), where(dottedRow("DefObj", "obj.Base"))],
  [["lib/defstatic.js", "Base"], ["lib/defobj.js", "Base"]])

// B23: a DOTTED `mixes_in` target through an import-bound receiver resolves through the module
// (a leaf-strategy result would have been `mixMe@decoy`).
const mixRow = landed.find((r: any) => String(r.t) === "mixes_in" && String(r.tgt) === "ns.mixMe")
check("B23. `mixes_in ns.mixMe` through a namespace import lands on the IMPORTED module's member",
  where(mixRow), ["lib/base.js", "mixMe"])

// B22: a member decorator whose receiver is an import binding resolves through the module.
const decRow = landed.find((r: any) => String(r.t) === "decorates" && String(r.tgt) === "deco.decoName")
check("B22. `@deco.decoName` through a namespace import lands on the IMPORTED module's member",
  where(decRow), ["lib/base.js", "decoName"])

// B26/B27 (wave-4 extension): named-import receiver and multi-segment namespace path.
const namedRow = (from: string, tgt: string) =>
  landed.find((r: any) => String(r.t) === "extends" && String(r.sourceSymbol) === from && String(r.tgt) === tgt)
check("B26. a NAMED-import receiver resolves its member on the imported object (`n2.Inner` / `Utils.Bar`)",
  [where(namedRow("ByNamed", "n2.Inner")), where(namedRow("ByStatic", "Utils.Bar"))],
  [["lib/objmod.js", "Inner"], ["lib/objmod.js", "Bar"]])
check("B27. a MULTI-SEGMENT namespace path resolves through the module (`top.ns.Inner`)",
  where(namedRow("ByDeep", "top.ns.Inner")), ["lib/objmod.js", "Inner"])

// B28/B29 (wave-5): uses member reads through an import binding.
const usesRow = (src: string, tgt: string) =>
  landed.find((r: any) => String(r.t) === "uses" && String(r.sourceSymbol) === src && String(r.tgt) === tgt)
check("B28. a uses member READ through a namespace import resolves (`readValue` -> ns.value)",
  where(usesRow("readValue", "value")), ["lib/readmod.js", "value"])
check("B29. a NESTED uses member read resolves through the chain (`readNested` -> ns.obj.run)",
  where(usesRow("readNested", "run")), ["lib/readmod.js", "run"])

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${total - failed} of ${total} checks (${failed} failing)`)
console.log(`temp project: ${projDir}`)
process.exit(failed === 0 ? 0 : 1)
