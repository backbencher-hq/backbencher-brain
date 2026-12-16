#!/usr/bin/env -S npx tsx
/**
 * FALSIFICATION for `applyPythonReceiverRootRefusal`: positive, every negative rule, the
 * module-root and same-file keeps, and idempotence, on synthetic plants in a COPY of the store.
 *
 * The plants are constructed so a NAME-ONLY rule (the one strategy 1 applies) would have bound
 * every one of them (the target name is the leaf spelling and exists exactly once in the project),
 * while the receiver-typed rule must keep the positives and refuse the negatives.
 *
 *   POSITIVE attr-inference    `self.model.method()` — model = Owner() inferred; target Owner.method
 *   POSITIVE ancestor          `self.inherited` — Child extends Base; target Base.inherited
 *   POSITIVE descendant        `self.provider.render()` — provider: Provider; target DefaultProvider.render
 *   POSITIVE lambda param      `lambda s: s.app.method()` — record_once(func: DeferredSetupFunction)
 *   POSITIVE module root       `json_mod.loads()` — imported module contains the target file
 *   POSITIVE same file         `self.local_method` — target in the source file
 *   NEGATIVE unknown receiver  `ctx.target` — ctx = helpers.make_ctx() has no resolvable type
 *   NEGATIVE type mismatch     `req.endpoint` — req: Request; target Scaffold.endpoint
 *   NEGATIVE no class owner    `app.config` — app: Provider; target module config
 *   NEGATIVE module root away  `json_mod.dumps` — module json.py, target in other.py
 *   NEGATIVE name mismatch     qualified.last != target name -> skipped, untouched
 *   IDEMPOTENT                 second run withdraws 0
 *
 * USAGE: npx tsx script/m14/python-receiver-root-refusal-falsify.ts --db <copy.db> [--corpus <dir>]
 * The DB is mutated; ONLY pass a throwaway copy.
 */
import Database from "better-sqlite3"
import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { applyPythonReceiverRootRefusal } from "../../src/ast/python-receiver-root-refusal"

const argv = process.argv.slice(2)
const argOf = (name: string): string | undefined => {
  const eq = argv.find((a) => a.startsWith(`${name}=`))
  if (eq) return eq.slice(name.length + 1)
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}
const dbArg = argOf("--db")
if (!dbArg) {
  console.error("usage: python-receiver-root-refusal-falsify.ts --db <copy.db> [--corpus <dir>]")
  process.exit(2)
}
const dbPath = resolve(dbArg)
if (dbPath.includes(`${join(".tmp-py-lane", "bb-head")}/`)) {
  console.error(`refusing to mutate the LIVE store at ${dbPath}; pass a copy`)
  process.exit(2)
}
const corpusDir = resolve(argOf("--corpus") ?? ".tmp-py-lane/rr-fix/probe-corpus")
const db = new Database(dbPath)
db.pragma("busy_timeout = 30000")

const pid = String((db.prepare("SELECT project_id AS p FROM brain_relationship LIMIT 1").get() as any).p)

// Remove any previous probe rows/files and neutralise the real r1 rows so the synthetic plants are
// the whole population the guard sees.
db.prepare(`DELETE FROM brain_relationship WHERE id LIKE ?`).run(`${pid}:__rrprobe__:%`)
db.prepare(`DELETE FROM brain_relationship WHERE metadata LIKE '%"qualified":"__rrprobe__%'`).run()
db.prepare(`DELETE FROM brain_symbol WHERE id LIKE ?`).run(`${pid}:__rrprobe__/%`)
db.prepare(`DELETE FROM brain_import WHERE id LIKE ?`).run(`${pid}:__rrprobe__/%`)
db.prepare(`DELETE FROM brain_file WHERE relative_path LIKE '__rrprobe__/%'`).run()
db.prepare(
  `UPDATE brain_relationship
      SET metadata = json_remove(metadata, '$.bindingBasis')
    WHERE json_extract(metadata, '$.bindingBasis') = 'r1-qualified-name'`,
).run()

// ── synthetic corpus ─────────────────────────────────────────────────────────────────────────
const files: Record<string, string[]> = {
  "__rrprobe__/types.py": [
    "class Base:",
    "    def inherited(self):",
    "        pass",
    "",
    "class Owner(Base):",
    "    def inherited(self):",
    "        pass",
    "",
    "    def method(self):",
    "        pass",
    "",
    "class Other:",
    "    def decoy(self):",
    "        pass",
    "",
    "    def target(self):",
    "        pass",
    "",
    "class Request:",
    "    def url_rule(self):",
    "        pass",
    "",
    "class Scaffold:",
    "    def endpoint(self):",
    "        pass",
    "",
    "class Provider:",
    "    def render(self):",
    "        pass",
    "",
    "class DefaultProvider(Provider):",
    "    def render(self):",
    "        pass",
    "",
    "class State:",
    "    def __init__(self, app: Owner) -> None:",
    "        self.app: Owner = app",
    "",
  ],
  "__rrprobe__/helpers.py": [
    "def make_ctx():",
    "    return None",
    "",
    "def update():",
    "    pass",
    "",
  ],
  "__rrprobe__/config.py": ["DEBUG = True", ""],
  "__rrprobe__/json.py": ["def loads():", "    pass", ""],
  "__rrprobe__/other.py": ["def dumps():", "    pass", ""],
  "__rrprobe__/use.py": [
    "from __rrprobe__ import helpers",
    "from __rrprobe__ import json as json_mod",
    "from __rrprobe__.types import DefaultProvider, Owner, Provider, Request, Scaffold, State",
    "",
    "DeferredSetupFunction = t.Callable[[\"State\"], None]",
    "",
    "",
    "class HasModel:",
    "    def __init__(self) -> None:",
    "        self.model = Owner()",
    "",
    "    def use(self):",
    "        return self.model.method()",
    "",
    "",
    "class HasProvider:",
    "    def __init__(self) -> None:",
    "        self.provider: Provider = DefaultProvider()",
    "",
    "    def use(self):",
    "        return self.provider.render()",
    "",
    "",
    "class Child(Base):",
    "    def use(self):",
    "        return self.inherited",
    "",
    "",
    "class Registrar:",
    "    def record_once(self, func):",
    "        pass",
    "",
    "    def before(self):",
    "        self.record_once(lambda s: s.app.method())",
    "",
    "",
    "class LocalOwner:",
    "    def local_method(self):",
    "        pass",
    "",
    "    def use(self):",
    "        return self.local_method",
    "",
    "",
    "def module_root():",
    "    return json_mod.loads()",
    "",
    "",
    "def module_root_elsewhere():",
    "    return json_mod.dumps()",
    "",
    "",
    "def unknown_receiver():",
    "    ctx = helpers.make_ctx()",
    "    return ctx.target",
    "",
    "",
    "def type_mismatch(req: Request):",
    "    return req.endpoint",
    "",
    "",
    "def no_class_owner(app: Provider):",
    "    return app.config",
    "",
    "",
    "def name_mismatch(app: Provider):",
    "    return app.something",
    "",
  ],
}
for (const [rel, lines] of Object.entries(files)) {
  mkdirSync(join(corpusDir, rel, ".."), { recursive: true })
  writeFileSync(join(corpusDir, rel), lines.join("\n"))
}
/** 1-based line number of the first line containing `needle` in a synthetic file, at or after `after`. */
const lineOf = (rel: string, needle: string, after = 1): number => {
  const lines = files[rel] ?? []
  for (let i = after - 1; i < lines.length; i++) {
    if ((lines[i] ?? "").includes(needle)) return i + 1
  }
  throw new Error(`lineOf: ${needle} not in ${rel} after ${after}`)
}
const atOrAfter = (rel: string, afterNeedle: string): number => lineOf(rel, afterNeedle)
/** Last line of the top-level block starting at `startLine` (next top-level class/def/assignment, minus 1). */
const blockEnd = (rel: string, startLine: number): number => {
  const lines = files[rel] ?? []
  for (let i = startLine; i < lines.length; i++) {
    const l = lines[i] ?? ""
    if (l.length > 0 && !l.startsWith(" ") && /^(class |def |[A-Za-z_])/.test(l)) return i
  }
  return lines.length
}

// ── store rows for the synthetic corpus ─────────────────────────────────────────────────────
const insFile = db.prepare(
  `INSERT INTO brain_file (id, project_id, path, relative_path, file_hash, language, is_test_file)
   VALUES (?, ?, ?, ?, ?, 'python', 0)`,
)
const insSym = db.prepare(
  `INSERT INTO brain_symbol
     (id, project_id, file_id, name, symbol_type, line_start, line_end, owner_symbol_id,
      return_type, parameters, qualified_name)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
)
const insImport = db.prepare(
  `INSERT INTO brain_import
     (id, project_id, file_id, imported_name, imported_as, import_path, import_type, is_external)
   VALUES (?, ?, ?, ?, ?, ?, 'from', 0)`,
)
const insRel = db.prepare(
  `INSERT INTO brain_relationship
     (id, project_id, source_symbol_id, target_symbol_id, target_external, relationship_type,
      confidence, is_cross_file, metadata, line_number)
   VALUES (?, ?, ?, ?, ?, 'uses', 0.7, ?, ?, ?)`,
)

const fileId = (rel: string): string => `${pid}:${rel}`
const symId = (rel: string, name: string, line: number): string => `${pid}:${rel}:${name}:${line}`

const ids: Record<string, string> = {}
const insertSym = (
  key: string,
  rel: string,
  name: string,
  kind: string,
  needle: string,
  owner: string | null,
  ret: string | null = null,
  params: Array<{ name: string; type?: string }> | null = null,
  after = 1,
): string => {
  const ls = lineOf(rel, needle, after)
  const le = kind === "class" || kind === "enum" || kind === "interface" ? blockEnd(rel, ls) : ls
  const id = symId(rel, name, ls)
  ids[key] = id
  insSym.run(
    id,
    pid,
    fileId(rel),
    name,
    kind,
    ls,
    le,
    owner,
    ret,
    params ? JSON.stringify(params) : null,
    name,
  )
  return id
}

const tx = db.transaction(() => {
  for (const rel of Object.keys(files)) {
    insFile.run(fileId(rel), pid, join(corpusDir, rel), rel, `probe-${rel}`)
  }

  // types.py
  const base = insertSym("base", "__rrprobe__/types.py", "Base", "class", "class Base:", null)
  insertSym("base.inherited", "__rrprobe__/types.py", "inherited", "method", "    def inherited(self):", base)
  const owner = insertSym("owner", "__rrprobe__/types.py", "Owner", "class", "class Owner(Base):", null)
  const afterOwner = lineOf("__rrprobe__/types.py", "class Owner(Base):")
  insertSym("owner.inherited", "__rrprobe__/types.py", "inherited", "method", "    def inherited(self):", owner, null, null, afterOwner)
  insertSym("owner.method", "__rrprobe__/types.py", "method", "method", "    def method(self):", owner, null, null, afterOwner)
  const other = insertSym("other", "__rrprobe__/types.py", "Other", "class", "class Other:", null)
  const afterOther = lineOf("__rrprobe__/types.py", "class Other:")
  insertSym("other.decoy", "__rrprobe__/types.py", "decoy", "method", "    def decoy(self):", other, null, null, afterOther)
  insertSym("other.target", "__rrprobe__/types.py", "target", "method", "    def target(self):", other, null, null, afterOther)
  insertSym("request", "__rrprobe__/types.py", "Request", "class", "class Request:", null)
  const scaf = insertSym("scaffold", "__rrprobe__/types.py", "Scaffold", "class", "class Scaffold:", null)
  insertSym("scaffold.endpoint", "__rrprobe__/types.py", "endpoint", "method", "    def endpoint(self):", scaf)
  const prov = insertSym("provider", "__rrprobe__/types.py", "Provider", "class", "class Provider:", null)
  insertSym("provider.render", "__rrprobe__/types.py", "render", "method", "    def render(self):", prov, null, null, lineOf("__rrprobe__/types.py", "class Provider:"))
  const defProv = insertSym("defaultProvider", "__rrprobe__/types.py", "DefaultProvider", "class", "class DefaultProvider(Provider):", null)
  insertSym("defaultProvider.render", "__rrprobe__/types.py", "render", "method", "    def render(self):", defProv, null, null, lineOf("__rrprobe__/types.py", "class DefaultProvider(Provider):"))
  const state = insertSym("state", "__rrprobe__/types.py", "State", "class", "class State:", null)
  insertSym("state.app", "__rrprobe__/types.py", "app", "property", "        self.app: Owner = app", state, "Owner")
  // helpers / config / json / other
  insertSym("helpers.make_ctx", "__rrprobe__/helpers.py", "make_ctx", "function", "def make_ctx():", null)
  insertSym("helpers.update", "__rrprobe__/helpers.py", "update", "function", "def update():", null)
  insertSym("config.module", "__rrprobe__/config.py", "config", "module", "DEBUG = True", null)
  insertSym("json.loads", "__rrprobe__/json.py", "loads", "function", "def loads():", null)
  insertSym("other.dumps", "__rrprobe__/other.py", "dumps", "function", "def dumps():", null)

  // use.py imports
  const imports: Array<[string, string, string]> = [
    ["helpers", "", "__rrprobe__"],
    ["json", "json_mod", "__rrprobe__"],
    ["DefaultProvider", "", "__rrprobe__.types"],
    ["Owner", "", "__rrprobe__.types"],
    ["Provider", "", "__rrprobe__.types"],
    ["Request", "", "__rrprobe__.types"],
    ["Scaffold", "", "__rrprobe__.types"],
    ["State", "", "__rrprobe__.types"],
  ]
  imports.forEach(([nm, as, ip], i) => {
    insImport.run(`${pid}:__rrprobe__:imp:${i}`, pid, fileId("__rrprobe__/use.py"), nm, as || null, ip)
  })

  // use.py symbols
  insertSym("deferred", "__rrprobe__/use.py", "DeferredSetupFunction", "variable", "DeferredSetupFunction = ", null)
  const hasModel = insertSym("hasModel", "__rrprobe__/use.py", "HasModel", "class", "class HasModel:", null)
  insertSym("hasModel.model", "__rrprobe__/use.py", "model", "property", "        self.model = Owner()", hasModel)
  insertSym("hasModel.use", "__rrprobe__/use.py", "use", "method", "        return self.model.method()", hasModel)
  const hasProv = insertSym("hasProvider", "__rrprobe__/use.py", "HasProvider", "class", "class HasProvider:", null)
  insertSym("hasProvider.provider", "__rrprobe__/use.py", "provider", "property", "        self.provider: Provider = DefaultProvider()", hasProv)
  insertSym("hasProvider.use", "__rrprobe__/use.py", "use", "method", "        return self.provider.render()", hasProv)
  const child = insertSym("child", "__rrprobe__/use.py", "Child", "class", "class Child(Base):", null)
  db.prepare(`UPDATE brain_symbol SET super_types = ? WHERE id = ?`).run(JSON.stringify(["Base"]), child)
  insertSym("child.use", "__rrprobe__/use.py", "use", "method", "        return self.inherited", child)
  const reg = insertSym("registrar", "__rrprobe__/use.py", "Registrar", "class", "class Registrar:", null)
  insertSym("registrar.record_once", "__rrprobe__/use.py", "record_once", "method", "    def record_once(self, func):", reg, null, [
    { name: "self" },
    { name: "func", type: "DeferredSetupFunction" },
  ])
  insertSym("registrar.before", "__rrprobe__/use.py", "before", "method", "        self.record_once(lambda s: s.app.method())", reg)
  const loc = insertSym("localOwner", "__rrprobe__/use.py", "LocalOwner", "class", "class LocalOwner:", null)
  insertSym("localOwner.local_method", "__rrprobe__/use.py", "local_method", "method", "    def local_method(self):", loc)
  insertSym("localOwner.use", "__rrprobe__/use.py", "use", "method", "        return self.local_method", loc)
  insertSym("fn.module_root", "__rrprobe__/use.py", "module_root", "function", "def module_root():", null)
  insertSym("fn.module_root_elsewhere", "__rrprobe__/use.py", "module_root_elsewhere", "function", "def module_root_elsewhere():", null)
  insertSym("fn.unknown_receiver", "__rrprobe__/use.py", "unknown_receiver", "function", "def unknown_receiver():", null)
  insertSym("fn.type_mismatch", "__rrprobe__/use.py", "type_mismatch", "function", "def type_mismatch(req: Request):", null, null, [
    { name: "req", type: "Request" },
  ])
  insertSym("fn.no_class_owner", "__rrprobe__/use.py", "no_class_owner", "function", "def no_class_owner(app: Provider):", null, null, [
    { name: "app", type: "Provider" },
  ])
  insertSym("fn.name_mismatch", "__rrprobe__/use.py", "name_mismatch", "function", "def name_mismatch(app: Provider):", null, null, [
    { name: "app", type: "Provider" },
  ])

  // plants: [key, sourceLine, qualified, targetId, expected]
  const plants: Array<[string, number, string, string]> = [
    ["attr-inference", lineOf("__rrprobe__/use.py", "return self.model.method()"), "self.model.method", ids["owner.method"]!],
    ["ancestor", lineOf("__rrprobe__/use.py", "return self.inherited"), "self.inherited", ids["base.inherited"]!],
    ["descendant", lineOf("__rrprobe__/use.py", "return self.provider.render()"), "self.provider.render", ids["defaultProvider.render"]!],
    ["lambda-param", lineOf("__rrprobe__/use.py", "lambda s: s.app.method()"), "s.app.method", ids["owner.method"]!],
    ["module-root", lineOf("__rrprobe__/use.py", "return json_mod.loads()"), "json_mod.loads", ids["json.loads"]!],
    ["same-file", lineOf("__rrprobe__/use.py", "return self.local_method"), "self.local_method", ids["localOwner.local_method"]!],
    ["unknown-receiver", lineOf("__rrprobe__/use.py", "return ctx.target"), "ctx.target", ids["other.target"]!],
    ["type-mismatch", lineOf("__rrprobe__/use.py", "return req.endpoint"), "req.endpoint", ids["scaffold.endpoint"]!],
    ["no-class-owner", lineOf("__rrprobe__/use.py", "return app.config"), "app.config", ids["config.module"]!],
    ["module-root-elsewhere", lineOf("__rrprobe__/use.py", "return json_mod.dumps()"), "json_mod.dumps", ids["other.dumps"]!],
    ["name-mismatch", lineOf("__rrprobe__/use.py", "return app.something"), "app.something", ids["other.decoy"]!],
  ]
  const sourceFor: Record<string, string> = {
    "attr-inference": ids["hasModel.use"]!,
    "ancestor": ids["child.use"]!,
    "descendant": ids["hasProvider.use"]!,
    "lambda-param": ids["registrar.before"]!,
    "module-root": ids["fn.module_root"]!,
    "same-file": ids["localOwner.use"]!,
    "unknown-receiver": ids["fn.unknown_receiver"]!,
    "type-mismatch": ids["fn.type_mismatch"]!,
    "no-class-owner": ids["fn.no_class_owner"]!,
    "module-root-elsewhere": ids["fn.module_root_elsewhere"]!,
    "name-mismatch": ids["fn.name_mismatch"]!,
  }
  for (const [key, line, qualified, tid] of plants) {
    insRel.run(
      `${pid}:__rrprobe__:rel:${key}`,
      pid,
      sourceFor[key]!,
      tid,
      qualified.split(".").pop()!,
      qualified.split(".").length > 1 ? 1 : 0,
      JSON.stringify({ qualified, bindingBasis: "r1-qualified-name", pythonSpecific: true }),
      line,
    )
  }
})
tx()

let failures = 0
const check = (name: string, got: unknown, want: unknown): void => {
  const ok = got === want
  if (!ok) failures++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(52)} got=${String(got)} want=${String(want)}`)
}
const bound = (key: string): boolean => {
  const r = db
    .prepare(`SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?`)
    .get(`${pid}:__rrprobe__:rel:${key}`) as any
  return r?.t != null
}
const policy = (key: string): string | null => {
  const r = db
    .prepare(`SELECT json_extract(metadata, '$.bindingPolicy') AS p FROM brain_relationship WHERE id = ?`)
    .get(`${pid}:__rrprobe__:rel:${key}`) as any
  return r?.p ?? null
}
const declineCode = (key: string): string | null => {
  const r = db
    .prepare(`SELECT json_extract(metadata, '$.withdrawalReasonCode') AS p FROM brain_relationship WHERE id = ?`)
    .get(`${pid}:__rrprobe__:rel:${key}`) as any
  return r?.p ?? null
}

console.log("BEFORE (plants bound by the store):")
for (const [key] of [
  ["attr-inference"],
  ["ancestor"],
  ["descendant"],
  ["lambda-param"],
  ["module-root"],
  ["same-file"],
  ["unknown-receiver"],
  ["type-mismatch"],
  ["no-class-owner"],
  ["module-root-elsewhere"],
  ["name-mismatch"],
] as Array<[string]>) {
  check(`${key} starts bound`, bound(key), true)
}

const r1 = applyPythonReceiverRootRefusal(db, pid, { apply: true, corpusRoot: corpusDir })
console.log("\nRESULT:", JSON.stringify(r1))

console.log("\nPOSITIVES (must stay bound):")
for (const key of ["attr-inference", "ancestor", "descendant", "lambda-param", "module-root", "same-file"]) {
  check(`${key} kept bound`, bound(key), true)
  check(`${key} has no withdrawal policy`, policy(key), null)
}
console.log("\nNEGATIVES (must be withdrawn):")
for (const [key, code] of [
  ["unknown-receiver", "receiver-type-unknown"],
  ["type-mismatch", "receiver-type-mismatch"],
  ["no-class-owner", "target-has-no-class-owner"],
  ["module-root-elsewhere", "target-has-no-class-owner"],
] as Array<[string, string]>) {
  check(`${key} withdrawn`, bound(key), false)
  check(`${key} policy is withdrawn-python-receiver-root`, policy(key), "withdrawn-python-receiver-root")
  check(`${key} withdrawalReasonCode`, declineCode(key), code)
  check(`${key} basis removed`, (db.prepare(`SELECT json_extract(metadata,'$.bindingBasis') AS b FROM brain_relationship WHERE id = ?`).get(`${pid}:__rrprobe__:rel:${key}`) as any)?.b ?? null, null)
}
console.log("\nNOT APPLICABLE (name mismatch untouched):")
check("name-mismatch still bound", bound("name-mismatch"), true)
check("name-mismatch no policy", policy("name-mismatch"), null)

const counts = {
  scanned: r1.scanned,
  kept: r1.kept,
  withdrawn: r1.withdrawn,
  keptTypeMatch: r1.keptTypeMatch,
  keptModuleRoot: r1.keptModuleRoot,
  keptSameFile: r1.keptSameFile,
  withdrawnTypeMismatch: r1.withdrawnTypeMismatch,
  withdrawnNoClassOwner: r1.withdrawnNoClassOwner,
  withdrawnUnknownReceiver: r1.withdrawnUnknownReceiver,
  skippedNotApplicable: r1.skippedNotApplicable,
}
check("scanned = 11 plants", counts.scanned, 11)
check("kept = 6 positives", counts.kept, 6)
check("withdrawn = 4 negatives", counts.withdrawn, 4)
check("skipped = 1 name mismatch", counts.skippedNotApplicable, 1)

console.log("\nIDEMPOTENT (second run):")
const r2 = applyPythonReceiverRootRefusal(db, pid, { apply: true, corpusRoot: corpusDir })
console.log("  second run:", JSON.stringify(r2))
check("second run withdraws 0", r2.withdrawn, 0)
check("second run keeps 6 bound positives", r2.kept, 6)
check("second run scans 7 surviving r1 rows", r2.scanned, 7)
check("second run skipped 1", r2.skippedNotApplicable, 1)

console.log(failures === 0 ? "\nFALSIFIER PASS" : `\nFALSIFIER FAILED (${failures} failures)`)
process.exit(failures === 0 ? 0 : 1)
