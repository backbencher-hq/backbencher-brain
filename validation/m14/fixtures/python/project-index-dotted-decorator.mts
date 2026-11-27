/**
 * DOTTED DECORATORS CARRY A MODULE CLAIM — the pinned probe for PY-D40.
 *
 * THE DEFECT THIS REPLACES, measured rather than argued. A dotted decorator's target is the WRITTEN
 * CHAIN (`@t.overload`), and the arbiter verifies such a target through its OWNER — the module root
 * `t`. Any project that publishes a symbol spelled `t` (an ordinary variable name) then REFUTES the
 * claim. On the whole-population indexed arm that produced **4,370 refuted claims** — every refuted
 * claim in the lane — while every one of them was a TRUE external dependency. The marker was wrong
 * for the SHAPE, so the lane refused the claim entirely and 15,317 dotted decorators sat unresolved.
 *
 * THE CLAIM THAT FITS THE SHAPE is `moduleNamespace`: the row is a member of the MODULE the root was
 * imported from, and a module is a file/directory space, not a declaration space. Its verification
 * is VERIFY-NEVER-REFUTE at the arbiter (a module the project turns out to ship reads `ext?`, never
 * a refutation), so `extFAIL` cannot rise by construction.
 *
 * WHAT THIS PROBE PINS — both directions, because a claim that always fires is as wrong as one that
 * never does:
 *
 *   A  CLAIM       `import typing as t` + `@t.overload`, project ships no `typing` -> `module-namespace`
 *                  with `externalSpecifier: "typing"`.
 *   B  PROJECT     the project DOES ship `typing.py` -> no claim at all (its own code).
 *   C  ALIASED     `import pkg.base as local` (a project module under an alias) -> no claim.
 *   D  NOT BOUND   `@app.route` where `app` is a call result, not an import -> no claim.
 *   E  FAIL-CLOSED with `complete` absent or false -> no claim, byte-identical to no index.
 *   F  THE POINT   a project symbol spelled exactly like the root (`t = 3`) does NOT stop the claim,
 *                  because the claim is about the MODULE. This is the single behaviour that made the
 *                  owner claim unusable, so it is asserted rather than assumed.
 *
 * Usage: bun run validation/m14/fixtures/python/project-index-dotted-decorator.mts
 * Exit 0 iff every assertion holds; 1 otherwise (each failure prints EXPECTED/ACTUAL).
 */
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dir ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")
const PROJ = path.join(ROOT, ".tmp-py", "probe-dotted-decorator")

// ── project A: ships no `typing`, and DELIBERATELY declares a symbol named `t` (case F) ─────────
const FILES_A: Record<string, string> = {
  "pkg/__init__.py": "",
  "pkg/base.py": "class Base:\n    pass\n",
  "pkg/ships_t.py": "# a project symbol spelled exactly like the decorator ROOT\nt = 3\n",
}

// ── project B: ships its own `typing.py` module (case B) ───────────────────────────────────────
const FILES_B: Record<string, string> = {
  "pkg/__init__.py": "",
  "typing.py": "def overload(*a, **k):\n    return lambda f: f\n",
}

const MAIN = [
  "import typing as t",
  "import pkg.base as local",
  "from flask import Flask",
  "",
  "app = Flask(__name__)",
  "",
  "@t.overload",
  "def decorated_by_a_third_party_module(a):",
  "    return a",
  "",
  "@local.something",
  "def decorated_by_a_project_module(a):",
  "    return a",
  "",
  "@app.route",
  "def decorated_by_a_value(a):",
  "    return a",
  "",
].join("\n")

type Edge = { type: string; target: string; metadata: Record<string, any> }
type Check = { id: string; ok: boolean; detail: string }
const checks: Check[] = []
const expect = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail })

/** The decorates rows, keyed by the function they decorate. */
function decoratesFor(edges: Edge[], fn: string): Edge[] {
  return edges.filter((e) => e.type === "decorates" && String(e.target).length > 0 && JSON.stringify(e.metadata ?? {}).includes(fn) === false && String(e.metadata?.decorated ?? "") === fn)
}

async function main(): Promise<number> {
  rmSync(PROJ, { recursive: true, force: true })
  const write = (files: Record<string, string>, dir: string, main: string) => {
    for (const [rel, content] of Object.entries(files)) {
      const abs = path.join(dir, rel)
      mkdirSync(path.dirname(abs), { recursive: true })
      writeFileSync(abs, content)
    }
    const mainPath = path.join(dir, "main.py")
    writeFileSync(mainPath, main)
    return mainPath
  }
  const mainA = write(FILES_A, path.join(PROJ, "a"), MAIN)
  const mainB = write(FILES_B, path.join(PROJ, "b"), MAIN)

  const engine: any = await import("../../../../src/ast/engine")
  const projectIndex: any = await import("../../../../src/ast/project-index")
  const analyzerMod: any = await import("../../../../src/ast/real-python-analyzer")
  const wasm = path.join(ROOT, "wasm", "tree-sitter-python.wasm")
  const parser = await engine.ASTEngine.getParser("python")
  const analyzer = new analyzerMod.RealPythonAnalyzer()

  const run = async (dir: string, files: Record<string, string>, mainPath: string, withIndex: "complete" | "unstated" | "false" | "none") => {
    let index: any = null
    if (withIndex !== "none") {
      index = await projectIndex.buildProjectIndexFromDisk(wasm, Object.keys(files).map((r) => path.join(dir, r)), projectIndex.PYTHON_DECLARATION_SPEC)
      if (withIndex === "complete") index.complete = true
      if (withIndex === "false") index.complete = false
      if (withIndex === "unstated") delete index.complete
    }
    const src = await import("node:fs").then((m) => m.readFileSync(mainPath, "utf8"))
    const tree = parser.parse(src)
    if (!tree) throw new Error("parse returned no tree")
    const res = await analyzer.analyze(tree.rootNode, src, mainPath, index === null ? {} : { projectIndex: index })
    return (res.relationships ?? []) as Edge[]
  }

  // HOW A DECORATES ROW IDENTIFIES ITS SUBJECT: the row's source is the decorated NAME's container and
  // the target is the decorator chain, so the probe matches on the TARGET the decorator wrote and on
  // the ROW's own line, which is the only field that says WHICH function it decorates.
  const byTarget = (edges: Edge[], target: string) => edges.filter((e) => e.type === "decorates" && String(e.target) === target)

  const edgesA = await run(path.join(PROJ, "a"), FILES_A, mainA, "complete")
  const third = byTarget(edgesA, "t.overload")
  // A + F: the claim lands even though the project declares `t`
  expect(
    "A/claim-on-a-third-party-module",
    third.length === 1 && third[0].metadata?.isExternalTarget === true && third[0].metadata?.externalReason === "module-namespace" && third[0].metadata?.externalSpecifier === "typing",
    `@t.overload must carry a module-namespace claim for typing; got ${JSON.stringify(third.map((e) => e.metadata))}`,
  )
  expect(
    "F/a-project-symbol-named-like-the-root-does-not-stop-the-claim",
    third.length === 1 && third[0].metadata?.externalReason === "module-namespace",
    "this project declares `t` (pkg/ships_t.py), which REFUTED the old owner claim; the module claim must be unaffected",
  )

  // C: a project module under an alias is this project's own code
  const local = byTarget(edgesA, "local.something")
  expect(
    "C/project-module-alias-not-claimed",
    local.length === 1 && local[0].metadata?.isExternalTarget !== true,
    `@local.something (pkg.base) is project code -> NO claim; got ${JSON.stringify(local.map((e) => e.metadata))}`,
  )

  // D: a root that is a VALUE, not an import binding, is never claimed
  const value = byTarget(edgesA, "app.route")
  expect(
    "D/value-receiver-not-claimed",
    value.length === 1 && value[0].metadata?.isExternalTarget !== true,
    `@app.route where app is a call result must carry NO claim; got ${JSON.stringify(value.map((e) => e.metadata))}`,
  )

  // B: the project ships `typing` itself
  const edgesB = await run(path.join(PROJ, "b"), FILES_B, mainB, "complete")
  const shipped = byTarget(edgesB, "t.overload")
  expect(
    "B/project-shipped-module-not-claimed",
    shipped.length === 1 && shipped[0].metadata?.isExternalTarget !== true,
    `project b ships typing.py -> @t.overload must carry NO claim; got ${JSON.stringify(shipped.map((e) => e.metadata))}`,
  )

  // E: fail-closed in both directions
  for (const mode of ["unstated", "false", "none"] as const) {
    const edges = await run(path.join(PROJ, "a"), FILES_A, mainA, mode)
    const rows = byTarget(edges, "t.overload")
    const claimed = rows.some((e) => e.metadata?.isExternalTarget === true)
    expect(
      `E/${mode}-is-a-no-op`,
      rows.length === 1 && !claimed,
      `with an index whose completeness is ${mode} the row must carry NO claim; got ${JSON.stringify(rows.map((e) => e.metadata))}`,
    )
  }

  const failed = checks.filter((c) => !c.ok)
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : `\n        ${c.detail}`}`)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

process.exit(await main())
