#!/usr/bin/env -S npx tsx
/**
 * ACCEPTANCE GATE for the three findings of the external review (2026-12-25):
 *
 *   1. RECALL — a call through an imported namespace / default-export object / CommonJS require is
 *      NOT resolved (`utils.isFunction(x)` style: 1 of 161 in review).
 *   2. WRONG EDGES — a call through an unknown receiver is bound by bare name to an unrelated
 *      project class (`list.add`, `dict.get`, `.getName()`, `.toString()`).
 *   3. GAPS UNDECLARED — `bb_impact` on `foo` returns "2 callers" and never mentions the
 *      unresolved sites named `foo`.
 *
 * Each case is built as a real source tree, indexed through the real pipeline (`indexProjectParallel`),
 * and read back from sqlite / computeImpact. Run:
 *
 *   npx tsx script/m14/verify-review-recall-and-gaps.ts
 *
 * Exit 0 = all checks hold.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"

let failed = 0
let total = 0
const check = (name: string, got: unknown, want: unknown) => {
  total++
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`)
}

const workdir = mkdtempSync(join(tmpdir(), "bb-review-"))
const dataDir = join(workdir, "data")
mkdirSync(dataDir, { recursive: true })
process.env.BB_DATA_DIR = dataDir

const { getProjectId } = await import("../../src/cli/index.ts")
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer.ts")
const { BrainDatabase } = await import("../../src/brain/database.ts")
const { computeImpact } = await import("../../src/lsp/impact.ts")

async function indexTree(name: string, files: Record<string, string>) {
  const projDir = join(workdir, name)
  for (const [rel, content] of Object.entries(files)) {
    const full = join(projDir, rel)
    mkdirSync(join(full, ".."), { recursive: true })
    writeFileSync(full, content)
  }
  const pid = (getProjectId as any)(projDir)
  await (indexProjectParallel as any)(pid, projDir, { onProgress: () => {} })
  const raw: any = await (BrainDatabase as any).getRawInstance(pid)
  return { pid, raw }
}

// ── 1. RECALL: TypeScript namespace + default-export + aliased imports ─────────────────────────
{
  const { pid, raw } = await indexTree("ts-recall", {
    "utils.ts": [
      "export function isFunction(x: unknown): boolean { return typeof x === 'function' }",
      "export default { isFunction }",
      "",
    ].join("\n"),
    "main.ts": [
      "import * as ns from './utils'",
      "import utils from './utils'",
      "import { isFunction as isFn } from './utils'",
      "export function use(x: unknown) {",
      "  const a = ns.isFunction(x)",
      "  const b = utils.isFunction(x)",
      "  const c = isFn(x)",
      "  return a && b && c",
      "}",
      "",
    ].join("\n"),
  })
  const calls = raw.prepare(
    `SELECT r.target_external AS te, json_extract(r.metadata,'$.calleeExpression') AS callee,
            ts.file_id AS tf, json_extract(r.metadata,'$.bindingBasis') AS basis
       FROM brain_relationship r
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'calls' ORDER BY r.line_number`,
  ).all(pid) as any[]
  const bound = calls.filter((c) => c.tf && String(c.tf).endsWith("utils.ts"))
  check("1a. TS namespace member `ns.isFunction(x)` is RESOLVED to utils.ts", calls.find((c) => c.callee === "ns.isFunction")?.tf, `${pid}:utils.ts`)
  check("1b. TS default-export member `utils.isFunction(x)` is RESOLVED to utils.ts", calls.find((c) => c.callee === "utils.isFunction")?.tf, `${pid}:utils.ts`)
  check("1c. TS aliased named import `isFn(x)` is RESOLVED to utils.ts", calls.find((c) => c.callee === "isFn")?.tf, `${pid}:utils.ts`)
  check("1d. all three calls bind to the import's module (3 of 3)", bound.length, 3)
  raw.close?.()
}

// ── 2. RECALL: JavaScript namespace + default + require ────────────────────────────────────────
{
  const { pid, raw } = await indexTree("js-recall", {
    "utils.js": "export function isFunction(x) { return typeof x === 'function' }\nexport default { isFunction }\n",
    "legacy.js": "function isFunction(x) { return true }\nmodule.exports = { isFunction }\n",
    "main.js": [
      "import * as ns from './utils.js'",
      "import utils from './utils.js'",
      "const req = require('./legacy.js')",
      "export function use(x) {",
      "  const a = ns.isFunction(x)",
      "  const b = utils.isFunction(x)",
      "  const c = req.isFunction(x)",
      "  return a && b && c",
      "}",
      "",
    ].join("\n"),
  })
  const calls = raw.prepare(
    `SELECT json_extract(r.metadata,'$.calleeExpression') AS callee, ts.file_id AS tf
       FROM brain_relationship r JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'calls'`,
  ).all(pid) as any[]
  check("2a. JS namespace member `ns.isFunction` is RESOLVED", calls.find((c) => c.callee === "ns.isFunction")?.tf, `${pid}:utils.js`)
  check("2b. JS default-export member `utils.isFunction` is RESOLVED", calls.find((c) => c.callee === "utils.isFunction")?.tf, `${pid}:utils.js`)
  check("2c. JS require-member `req.isFunction` is RESOLVED", calls.find((c) => c.callee === "req.isFunction")?.tf, `${pid}:legacy.js`)
  raw.close?.()
}

// ── 3. WRONG EDGES: unknown receiver bound by name must be a name-only candidate, not resolved ──
{
  const { pid, raw } = await indexTree("py-wrong", {
    "alpha.py": "class Alpha:\n    def add(self): return 1\n",
    "use.py": "def f(x):\n    return x.add()\n",
  })
  const row = raw.prepare(
    `SELECT json_extract(r.metadata,'$.bindingBasis') AS basis,
            json_extract(r.metadata,'$.nameOnlyCandidate') AS cand, r.confidence AS conf
       FROM brain_relationship r
      WHERE r.project_id = ? AND r.relationship_type = 'calls'`,
  ).get(pid) as any
  check("3a. Python `x.add()` through an unknown receiver is `name-only`", row?.basis, "name-only")
  check("3b. and marked nameOnlyCandidate", Number(row?.cand), 1)
  check("3c. and its confidence is floored at 0.5", Number(row?.conf), 0.5)
  raw.close?.()
}
{
  const { pid, raw } = await indexTree("java-wrong", {
    "Alpha.java": "class Alpha { void add(String s) { } }\n",
    "Use.java": "class Use {\n  void f(Alpha a) { a.copy().add(\"x\"); }\n}\n",
  })
  const row = raw.prepare(
    `SELECT json_extract(r.metadata,'$.bindingBasis') AS basis,
            json_extract(r.metadata,'$.nameOnlyCandidate') AS cand
       FROM brain_relationship r
      WHERE r.project_id = ? AND r.relationship_type = 'calls'
        AND json_extract(r.metadata,'$.javaCallExpression') LIKE '%copy.add%'`,
  ).get(pid) as any
  check("3d. Java chained-receiver call `a.copy().add()` is `name-only`", row?.basis, "name-only")
  check("3e. and marked nameOnlyCandidate", Number(row?.cand), 1)
  raw.close?.()
}

// ── 5. ADDITIONAL RECALL SHAPES (barrel re-export, star, default object literal) ───────────────
{
  const { pid, raw } = await indexTree("barrel-shapes", {
    "leaf.ts": "export function leafFn() { return 1 }\n",
    "barrel.ts": "export { leafFn } from './leaf'\n",
    "star.ts": "export * from './leaf'\n",
    "main.ts": [
      "import * as b from './barrel'",
      "import * as s from './star'",
      "export function use() { return b.leafFn() + s.leafFn() }",
      "",
    ].join("\n"),
  })
  const calls = raw.prepare(
    `SELECT json_extract(r.metadata,'$.calleeExpression') AS callee, ts.file_id AS tf, json_extract(r.metadata,'$.bindingBasis') AS basis
       FROM brain_relationship r JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'calls'`,
  ).all(pid) as any[]
  check("5a. namespace member through a re-exporting barrel resolves", calls.find((c) => c.callee === "b.leafFn")?.tf, `${pid}:leaf.ts`)
  check("5b. namespace member through a star barrel resolves", calls.find((c) => c.callee === "s.leafFn")?.tf, `${pid}:leaf.ts`)
  raw.close?.()
}
{
  const { pid, raw } = await indexTree("default-object", {
    "obj.ts": "export default { alpha() { return 1 }, beta() { return 2 } }\n",
    "main.ts": "import obj from './obj'\nexport function use() { return obj.alpha() }\n",
  })
  const call = raw.prepare(
    `SELECT json_extract(r.metadata,'$.calleeExpression') AS callee, ts.file_id AS tf
       FROM brain_relationship r JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'calls'`,
  ).get(pid) as any
  check("5c. default-export inline object member `obj.alpha()` resolves", call?.tf, `${pid}:obj.ts`)
  raw.close?.()
}

// ── 4. GAPS DECLARED: bb_impact shows unresolved inbound sites next to bound callers ───────────
{
  const { pid, raw } = await indexTree("impact-gaps", {
    "lib.js": "export function foo() { return 1 }\n",
    "a.js": "import { foo } from './lib.js'\nexport function c1() { return foo() }\nexport function c2() { return foo() }\n",
    "b.js": "export function u1(obj) { return obj.foo() }\nexport function u2(obj) { return obj.foo() }\n",
  })
  const r = await computeImpact(raw as any, pid, "foo")
  check("4a. impact on foo still reports the 2 bound callers", r.shownCount, 2)
  check("4b. and declares the unresolved inbound sites (unboundByName = 2)", r.unresolvedIncoming?.unboundByName, 2)
  check("4c. with a note explaining the count is a floor", typeof r.unresolvedIncoming?.note === "string" && r.unresolvedIncoming!.note.includes("UNBOUND"), true)
  raw.close?.()
}

// ── 6. ROUND 2: default-import call, inherited this/super, unresolved alias counter ─────────────
{
  const { pid, raw } = await indexTree("default-call", {
    "d.ts": "export default function helper() { return 1 }\nexport const other = 2\n",
    "main.ts": "import h from './d'\nexport function use() { return h() }\n",
  })
  const call = raw.prepare(
    `SELECT json_extract(r.metadata,'$.calleeExpression') AS callee, ts.file_id AS tf
       FROM brain_relationship r JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'calls'`,
  ).get(pid) as any
  check("6a. default-import call `h()` resolves to the default export symbol", call?.tf, `${pid}:d.ts`)
  raw.close?.()
}
{
  const { pid, raw } = await indexTree("inherit-calls", {
    "Base.ts": "export class Base { greet() { return 'hi' } }\n",
    "Child.ts": "import { Base } from './Base'\nexport class Child extends Base {\n  hello() { return this.greet() }\n  over() { return super.greet() }\n}\n",
  })
  const calls = raw.prepare(
    `SELECT json_extract(r.metadata,'$.calleeExpression') AS callee, ts.file_id AS tf, json_extract(r.metadata,'$.bindingBasis') AS basis
       FROM brain_relationship r JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'calls'`,
  ).all(pid) as any[]
  check("6b. inherited `this.m()` across files resolves to the base declaration", calls.find((c) => c.callee === "this.greet")?.tf, `${pid}:Base.ts`)
  check("6c. `super.m()` resolves to the base declaration", calls.find((c) => c.callee === "super.greet")?.tf, `${pid}:Base.ts`)
  raw.close?.()
}
{
  const { pid, raw } = await indexTree("alias-counter", {
    "foo.ts": "export function foo() { return 1 }\n",
    "use.ts": "import { foo as h } from './foo'\nexport function callIt() { return h() }\nexport function withLocal() { const foo = () => 1; return foo() }\n",
  })
  // h() resolves via import-alias; the shadowed local call stays unresolved under a scope-qualified
  // name (`withLocal\0foo`), and the counter must see it by the leaf after the NUL.
  const r = await computeImpact(raw as any, pid, "foo")
  check("6d. unresolved counter sees the scope-qualified `withLocal\\0foo` miss", (r.unresolvedIncoming?.unboundByName ?? 0) >= 1, true)
  raw.close?.()
}

{
  const { pid, raw } = await indexTree("named-object", {
    "utils.js": "export const utils = { isFunction(x) { return typeof x === 'function' } }\n",
    "main.js": "import { utils } from './utils.js'\nexport function use(x) { return utils.isFunction(x) }\n",
  })
  const call = raw.prepare(
    `SELECT json_extract(r.metadata,'$.calleeExpression') AS callee, ts.file_id AS tf
       FROM brain_relationship r JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'calls'`,
  ).get(pid) as any
  check("6e. named import of an object: `utils.isFunction()` resolves", call?.tf, `${pid}:utils.js`)
  raw.close?.()
}

{
  const { pid, raw } = await indexTree("axios-shape", {
    "utils.js": "const utils = {\n  isFunction(x) { return typeof x === 'function' },\n  isString(x) { return typeof x === 'string' }\n}\nexport default utils\n",
    "main.js": "import utils from './utils.js'\nexport function use(x) { return utils.isFunction(x) && utils.isString(x) }\n",
  })
  const calls = raw.prepare(
    `SELECT json_extract(r.metadata,'$.calleeExpression') AS callee, ts.file_id AS tf
       FROM brain_relationship r JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'calls'`,
  ).all(pid) as any[]
  check("6f. axios shape: default import of a named const object resolves `utils.isFunction()`", calls.find((c) => c.callee === "utils.isFunction")?.tf, `${pid}:utils.js`)
  check("6g. axios shape: second member `utils.isString()` resolves too", calls.find((c) => c.callee === "utils.isString")?.tf, `${pid}:utils.js`)
  raw.close?.()
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${total - failed} of ${total} checks`)
try { rmSync(workdir, { recursive: true, force: true }) } catch {}
process.exit(failed === 0 ? 0 : 1)
