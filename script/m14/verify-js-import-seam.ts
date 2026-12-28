/**
 * JS IMPORT SEAM — the pin for `brain_import`'s per-import binding and type.
 *
 * WHY THIS EXISTS. Measured read back out of a real index (`packages/svelte/src`, 368
 * files, and reproduced on a two-file project), EVERY javascript import was stored as
 *
 *     imported_name = './wrapper/wrapper_bench.js'   (the MODULE, not a name)
 *     imported_as   = NULL                            (the local binding, dropped)
 *     import_type   = 'named'                         (even for default and namespace)
 *
 * and `import * as ns from './m'` published NO binding anywhere in its record. Two
 * consumers felt it: `src/ast/patterns.ts` computes unused imports as
 * `usedName = imported_as || imported_name` and then looks that name up IN THE FILE — for
 * this lane it searched for a module specifier the source never writes — and no resolver
 * could attribute an edge whose target is an imported binding, because the store had never
 * recorded which local name the import bound.
 *
 * WHAT IT ASSERTS, end to end and by RUNNING THE INDEXER, never by reading the mapping:
 * a two-file project is indexed through the production path (`indexProjectParallel`), and
 * `brain_import` is read back for all four import forms plus a side-effect import.
 *
 *   1. `import thing from './m.js'`        -> imported_name thing, imported_as NULL, default
 *   2. `import { alpha } from './m.js'`    -> imported_name alpha, imported_as NULL, named
 *   3. `import { beta as bee }`            -> imported_name beta,  imported_as bee,  named
 *   4. `import * as ns from './m.js'`      -> imported_name ./m.js, imported_as ns,  namespace
 *   5. `import './m.js'`                   -> a module-shaped row with NO binding (side-effect)
 *
 * NOTE (2026-12-27): an UNALIASED import records `imported_as = NULL` — the local binding IS the
 * declared name and `verify-import-alias.ts` pins that NULL ("a plain import stores NULL, not an
 * empty string"); consumers read `imported_as || imported_name`. This gate was written against an
 * older shape (imported_name = the module for every row) and had been stale.
 *
 * Plus two PINS, so a future change to the same seam is visible rather than silent:
 * `imported_name` still holds the module specifier for the MODULE-SHAPED namespace record, and
 * the `imports` EDGE spellings follow the current convention — a local NAMED specifier publishes
 * the bare DECLARED name (JSD53), a default/namespace keeps the module-qualified spelling, and a
 * side-effect import emits one file-level `./m.js:*` row.
 *
 * Exit 0 = every row matches. Exit 1 = at least one does not (prints which).
 *
 *   bun run script/m14/verify-js-import-seam.ts
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const ROOT = process.cwd()
const workdir = fs.mkdtempSync(path.join(os.tmpdir(), "bb-import-seam-"))
const projDir = path.join(workdir, "proj")
const dataDir = path.join(workdir, "data")
fs.mkdirSync(projDir, { recursive: true })
fs.mkdirSync(dataDir, { recursive: true })
process.env.BB_DATA_DIR = dataDir

fs.writeFileSync(path.join(projDir, "m.js"), [
  "export default function thing() { return 1 }",
  "export function alpha() { return 2 }",
  "export function beta() { return 3 }",
  "export function gamma() { return 4 }",
  "",
].join("\n"))
fs.writeFileSync(path.join(projDir, "a.js"), [
  "import thing from './m.js'",
  "import { alpha } from './m.js'",
  "import { beta as bee } from './m.js'",
  "import * as ns from './m.js'",
  "import './m.js'",
  "",
  "export function use() {",
  "  return [thing(), alpha(), bee(), ns.gamma()]",
  "}",
  "",
].join("\n"))

const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
const { BrainDatabase } = await import(path.join(ROOT, "src/brain/database.ts"))
const pid = (getProjectId as any)(projDir)
await indexProjectParallel(pid, projDir, { onProgress: () => {} } as any)

const raw: any = await (BrainDatabase as any).getRawInstance(pid)
const rows = raw.prepare(
  "SELECT imported_name, imported_as, import_path, import_type FROM brain_import ORDER BY imported_as",
).all() as any[]
const edges = raw.prepare(
  "SELECT target_external AS t, metadata FROM brain_relationship WHERE relationship_type = 'imports' ORDER BY target_external",
).all() as any[]

let failed = 0
const check = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`)
}

// THE CURRENT CONVENTION (measured, not assumed). An unaliased import's local binding IS the
// declared name, so `imported_as` is NULL (pinned by `verify-import-alias.ts`: "a plain import
// stores NULL, not an empty string") and the binding is read as `imported_as || imported_name`.
// The namespace form records `imported_as = ns`; the module-shaped side-effect row binds nothing.
const byNameAndAs = new Map<string, any>()
for (const r of rows) byNameAndAs.set(`${String(r.imported_name)}|${r.imported_as ?? ""}`, r)
const byBinding = new Map<string, any>()
for (const r of rows) {
  const key = String(r.imported_as ?? "")
  if (!byBinding.has(key)) byBinding.set(key, r)
}
const row = (name: string, as: string | null = null) => byNameAndAs.get(`${name}|${as ?? ""}`)

check("1. default import records its LOCAL BINDING and type",
  [row("thing")?.imported_name, row("thing")?.imported_as ?? null, row("thing")?.import_type], ["thing", null, "default"])
check("2. named import records its LOCAL BINDING and type",
  [row("alpha")?.imported_name, row("alpha")?.imported_as ?? null, row("alpha")?.import_type], ["alpha", null, "named"])
check("3. aliased import records the LOCAL name `bee` and its DECLARED name `beta`",
  [byBinding.get("bee")?.imported_name, byBinding.get("bee")?.imported_as, byBinding.get("bee")?.import_type], ["beta", "bee", "named"])
check("4. namespace import records the alias `ns` — the binding that was published NOWHERE",
  [byBinding.get("ns")?.imported_as, byBinding.get("ns")?.import_type], ["ns", "namespace"])
check("5. a side-effect import binds no name (a module-shaped row with a NULL binding)",
  rows.some((r) => String(r.imported_name) === "./m.js" && (r.imported_as ?? null) === null), true)
check("PIN — imported_name carries the module specifier for the module-shaped namespace record",
  byBinding.get("ns")?.imported_name, "./m.js")
// THE CURRENT EDGE SPELLINGS (JSD53 + JA-A09 + JA-056): a local NAMED specifier publishes the
// bare DECLARED name (`alpha`, `beta`); a default/namespace keeps the module-qualified spelling
// (`./m.js:thing`, `./m.js:*`); a side-effect import emits one file-level `./m.js:*` row.
check("PIN — the `imports` edge spellings are the lane's current declared-name convention",
  edges.map((e) => e.t),
  ["./m.js:*", "./m.js:*", "./m.js:thing", "alpha", "beta"])
check("PIN — the edge metadata still declares the DECLARED name and kind",
  edges.map((e) => [JSON.parse(e.metadata ?? "{}").declaredName, JSON.parse(e.metadata ?? "{}").declaredKind]),
  [["*", "namespace"], ["*", "sideEffect"], ["default", "default"], ["alpha", "named"], ["beta", "named"]])
