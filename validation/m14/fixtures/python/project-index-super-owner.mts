/**
 * CROSS-FILE `super()` OWNERS — the pinned probe for the analyzer's second project-index pass.
 *
 * WHY A PROBE AND NOT A FLAT FIXTURE. The behaviour is exactly `context.projectIndex.complete ===
 * true`, so a flat fixture (and every sampled or index-less run) supplies no index and can only
 * prove the NO-OP. This probe builds a synthetic project, states `complete = true` (true: it
 * indexes every file of that project), and asserts what the capability claims and what it refuses.
 *
 * THE GAP IT CLOSES. A class whose base lives in another module has an EMPTY in-file chain, so
 * `super().m()` published no owner even when the project declares the base and `m` inside it. On
 * the corpus that was 2,807 `super().` sites of which only 404 prove an owner inside their own file.
 *
 * WHAT MUST BE TRUE, in both directions:
 *
 *   A  RESOLUTION   a base the file does NOT declare, declared ONCE in the project as a class,
 *                   and it declares the member -> the row carries `metadata.owner` = that class.
 *   B  ANCESTOR     an IN-FILE base whose own base is in another module -> the owner is the
 *                   ANCESTOR, not the in-file base (the walk must not stop at the file boundary).
 *   C  IN-FILE WINS an in-file base that declares the member keeps its own answer (the project arm
 *                   is a fallback, never an override).
 *   D  TWICE-DECLARED a base name the project declares twice identifies NO single class -> no owner
 *                   (the false-binding class this lane already refused: symbolCounts must be 1).
 *   E  QUALIFIED    `mod.Base` stays REFUSED even when the project has one `Base`: the maps are
 *                   bare-name keyed and carry no module identity, so the qualifier cannot be checked.
 *   F  NOT A CLASS  a base the project declares as a function is not a class -> no owner.
 *   G  FAIL-CLOSED  with `complete` ABSENT or false the output must be byte-identical to no index:
 *                   the guard is `=== true`, never truthiness (`undefined === false` is false, so a
 *                   `=== false` guard would let an unstated index drive the pass).
 *
 * Usage: bun run validation/m14/fixtures/python/project-index-super-owner.mts
 * Exit 0 iff every assertion holds; 1 otherwise (each failure prints EXPECTED/ACTUAL, because a pin
 * that cannot fail proves nothing).
 */
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dir ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")
const PROJ = path.join(ROOT, ".tmp-py", "probe-super")

// ── the synthetic project ────────────────────────────────────────────────────────────────────────
// `base.Base.shared` exists in another module: the A case.
// `mid.Mid` extends `base.Base`: the B case (in-file `Local` extends `mid.Mid`... via import).
// `twin_one.Twin` / `twin_two.Twin`: the D case — one name, two classes.
// `fnmod.helper` is a FUNCTION: the F case.
const FILES: Record<string, string> = {
  "pkg/__init__.py": "",
  "pkg/base.py": [
    "class Base:",
    "    def shared(self):",
    "        return 1",
    "",
    "    def only_base(self):",
    "        return 2",
    "",
  ].join("\n"),
  "pkg/mid.py": [
    "from pkg.base import Base",
    "",
    "class Mid(Base):",
    "    def mid_only(self):",
    "        return 3",
    "",
  ].join("\n"),
  "pkg/twin_one.py": "class Twin:\n    def twin_member(self):\n        return 4\n",
  "pkg/twin_two.py": "class Twin:\n    def twin_member(self):\n        return 5\n",
  "pkg/fnmod.py": "def helper():\n    return 6\n",
}

// The file UNDER TEST. A: `from pkg.base import Base` -> `super().shared()`.
// B: a LOCAL hierarchy whose parent comes from another module (`Local(Mid)`, Mid in pkg/mid.py).
// C: `Sibling(Base)` declared in THIS file with `own()` — the in-file proof must win.
// D: `Twice(Twin)` where Twin is declared twice project-wide.
// E: `Qual(qual.Base)` — qualified base, refused even though `Base` is unique.
// F: `Fn(fnmod.helper)`-shaped base leaf that the project declares as a function.
const MAIN = [
  "from pkg.base import Base",
  "from pkg.mid import Mid",
  "from pkg.twin_one import Twin",
  "import pkg.base as qual",
  "import pkg.fnmod as fnmod",
  "",
  "class Sibling(Base):",
  "    def own(self):",
  "        return 10",
  "",
  "class Sub(Sibling):",
  "    def run_in_file(self):",
  "        return super().own()", // C: owner Sibling (IN-FILE base, project must not override)
  "",
  "class Child(Base):",
  "    def run_project(self):",
  "        self.own_local()",
  "        return super().shared()", // A: owner Base (project)
  "",
  "    def run_base(self):",
  "        return super().only_base()", // A: owner Base (project)
  "",
  "    def own_local(self):",
  "        return 11",
  "",
  "class Local(Mid):",
  "    def go_ancestor(self):",
  "        return super().shared()", // B: the ANCESTOR Base, not Mid
  "",
  "    def go_mid(self):",
  "        return super().mid_only()", // B control: Mid itself declares it
  "",
  "class LocalBase(Base):",
  "    def local_only(self):",
  "        return 12",
  "",
  "class Grand(LocalBase):",
  "    def run_grand(self):",
  "        return super().shared()", // I: IN-FILE base, ancestor in ANOTHER module
  "",
  "class Twice(Twin):",
  "    def go_twice(self):",
  "        return super().twin_member()", // D: refused, Twin is declared twice
  "",
  "class Qual(qual.Base):",
  "    def go_qual(self):",
  "        return super().shared()", // E: refused, qualified base
  "",
  "class Fn(fnmod.helper):",
  "    def go_fn(self):",
  "        return super().shared()", // F: refused, helper is not a class
  "",
].join("\n")

type Edge = { type: string; target: string; source: string; metadata: Record<string, any> }
type Check = { id: string; ok: boolean; detail: string }
const checks: Check[] = []
const expect = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail })

/** The owner published for a call to `target` from `source`. */
function ownerOf(edges: Edge[], target: string, source?: string): string | undefined {
  const e = edges.find(
    (x) => x.type === "calls" && String(x.target) === target && (source === undefined || String(x.source).includes(source)),
  )
  return e?.metadata?.owner as string | undefined
}

async function main(): Promise<number> {
  rmSync(PROJ, { recursive: true, force: true })
  for (const [rel, content] of Object.entries(FILES)) {
    const abs = path.join(PROJ, rel)
    mkdirSync(path.dirname(abs), { recursive: true })
    writeFileSync(abs, content)
  }
  const mainPath = path.join(PROJ, "child.py")
  writeFileSync(mainPath, MAIN)

  const engine: any = await import("../../../../src/ast/engine")
  const projectIndex: any = await import("../../../../src/ast/project-index")
  const analyzerMod: any = await import("../../../../src/ast/real-python-analyzer")
  const wasm = path.join(ROOT, "wasm", "tree-sitter-python.wasm")
  const projectFiles = Object.keys(FILES).map((rel) => path.join(PROJ, rel))

  const parser = await engine.ASTEngine.getParser("python")
  const analyzer = new analyzerMod.RealPythonAnalyzer()
  const analyzeWith = async (index: any): Promise<Edge[]> => {
    const tree = parser.parse(MAIN)
    if (!tree) throw new Error("parse returned no tree")
    const result = await analyzer.analyze(tree.rootNode, MAIN, mainPath, index === null ? {} : { projectIndex: index })
    return (result.relationships ?? []) as Edge[]
  }

  // ── the complete index: every file of the synthetic project, completeness STATED ─────────────
  const index = await projectIndex.buildProjectIndexFromDisk(wasm, projectFiles, projectIndex.PYTHON_DECLARATION_SPEC)
  index.complete = true
  const edges = await analyzeWith(index)

  // A — RESOLUTION through the project
  expect(
    "A/project-owner-shared",
    ownerOf(edges, "shared", "run_project") === "Base",
    `super().shared() in Child.run_project must carry owner Base; got ${JSON.stringify(ownerOf(edges, "shared", "run_project"))}`,
  )
  expect(
    "A/project-owner-only_base",
    ownerOf(edges, "only_base") === "Base",
    `super().only_base() must carry owner Base; got ${JSON.stringify(ownerOf(edges, "only_base"))}`,
  )

  // B — the ANCESTOR that lives in another module is named, not the in-file base
  expect(
    "B/ancestor-in-another-module",
    ownerOf(edges, "shared", "go_ancestor") === "Base",
    `Local(Mid) -> super().shared() must name Base (the ancestor), not Mid; got ${JSON.stringify(ownerOf(edges, "shared", "go_ancestor"))}`,
  )
  expect(
    "B/control-in-file-base-still-named",
    ownerOf(edges, "mid_only") === "Mid",
    `Local(Mid) -> super().mid_only() must name Mid; got ${JSON.stringify(ownerOf(edges, "mid_only"))}`,
  )

  // C — an in-file base is never overridden by the project
  expect(
    "C/in-file-proof-wins",
    ownerOf(edges, "own", "run_in_file") === "Sibling",
    `Sub(Sibling) -> super().own() must name the IN-FILE Sibling; got ${JSON.stringify(ownerOf(edges, "own", "run_in_file"))}`,
  )

  // D — a twice-declared class name proves nothing
  expect(
    "D/twice-declared-refused",
    ownerOf(edges, "twin_member", "go_twice") === undefined,
    `Twin is declared twice project-wide -> NO owner; got ${JSON.stringify(ownerOf(edges, "twin_member", "go_twice"))}`,
  )

  // E — a QUALIFIED base is refused even when the project has one such class
  expect(
    "E/qualified-base-refused",
    ownerOf(edges, "shared", "go_qual") === undefined,
    `qual.Base is qualified -> NO owner even though Base is unique; got ${JSON.stringify(ownerOf(edges, "shared", "go_qual"))}`,
  )

  // F — a name the project declares as a FUNCTION is not a class
  expect(
    "F/not-a-class-refused",
    ownerOf(edges, "shared", "go_fn") === undefined,
    `fnmod.helper is a function, not a class -> NO owner; got ${JSON.stringify(ownerOf(edges, "shared", "go_fn"))}`,
  )

  // ── I — THE ANCESTOR HOP: the base IS in this file, its parent is NOT ────────────────────
  // `Grand(LocalBase)` where `LocalBase` extends the imported `Base`. The in-file walk descends to
  // LocalBase and stops at the file boundary; without the hop to the PROJECT's bases of LocalBase
  // this row keeps no owner (measured: the M5 mutation of exactly that line leaves every other
  // check green).
  expect(
    "I/ancestor-hop-from-an-in-file-base",
    ownerOf(edges, "shared", "run_grand") === "Base",
    `Grand(LocalBase(Base)) -> super().shared() must hop to Base; got ${JSON.stringify(ownerOf(edges, "shared", "run_grand"))}`,
  )

  // ── H — THE KIND GUARD IS FALSIFIABLE, not decoration ──────────────────────────────────
  // `typeMembers` happens to be empty for a non-class declaration, so case F alone would pass
  // even with the `typeKinds === "class"` guard deleted (measured: an M3 mutation of exactly that
  // line leaves F green). The guard's OWN claim is that a name the project does not declare as a
  // class is never named — so the probe states that condition directly, by writing the kind the
  // index writes when one name is declared as two different kinds (`prior !== kind -> "unknown"`).
  const kindBroken = await projectIndex.buildProjectIndexFromDisk(wasm, projectFiles, projectIndex.PYTHON_DECLARATION_SPEC)
  kindBroken.complete = true
  kindBroken.typeKinds.set("Base", "unknown")
  const kindEdges = await analyzeWith(kindBroken)
  expect(
    "H/non-class-kind-refused",
    ownerOf(kindEdges, "shared", "run_project") === undefined,
    `Base declared with kind "unknown" must name NO owner; got ${JSON.stringify(ownerOf(kindEdges, "shared", "run_project"))}`,
  )

  // ── G — FAIL-CLOSED: the no-op must be BYTE-IDENTICAL to running with no index at all ────────
  const noIndex = await analyzeWith(null)
  const unstated = await projectIndex.buildProjectIndexFromDisk(wasm, projectFiles, projectIndex.PYTHON_DECLARATION_SPEC)
  delete (unstated as any).complete
  const unstatedEdges = await analyzeWith(unstated)
  const falseIndex = await projectIndex.buildProjectIndexFromDisk(wasm, projectFiles, projectIndex.PYTHON_DECLARATION_SPEC)
  falseIndex.complete = false
  const falseEdges = await analyzeWith(falseIndex)
  const shape = (list: Edge[]) =>
    JSON.stringify(list.map((e) => [e.type, e.target, e.source, e.metadata?.owner ?? null]).sort())
  expect(
    "G/unstated-complete-is-a-no-op",
    shape(unstatedEdges) === shape(noIndex),
    "an index whose completeness nobody stated must produce the no-index output exactly",
  )
  expect(
    "G/complete-false-is-a-no-op",
    shape(falseEdges) === shape(noIndex),
    "complete=false must produce the no-index output exactly",
  )
  expect(
    "G/no-index-has-no-project-owner",
    ownerOf(noIndex, "shared", "run_project") === undefined,
    `without an index the row must carry NO owner; got ${JSON.stringify(ownerOf(noIndex, "shared", "run_project"))}`,
  )

  const failed = checks.filter((c) => !c.ok)
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : `\n        ${c.detail}`}`)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

process.exit(await main())
