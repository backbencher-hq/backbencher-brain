/**
 * A RELATIVE IMPORT'S BINDING, CLAIMED ONLY WHERE THE NAME MODEL HAS NO ANSWER — the probe for PY-D50.
 *
 * `from .utils import urlparse` binds `urlparse` in this file and no declaration here answers to it:
 * **3,163 rows** corpus-wide name such a binding. Emitted UNCONDITIONALLY the claim cost 73,291
 * resolutions (PY-D43) and was reverted; the indexed arm made the scope it needed available, and the
 * scope is `projectIndex.symbolCounts > 1` — a name the project declares TWICE OR MORE is one the name
 * model cannot answer, so a claim there is ADDITIVE.
 *
 * THREE ITERATIONS WERE MEASURED ON TWO REAL REPOSITORIES BEFORE THIS SHIPPED:
 *   loose scope   (skip only names declared exactly once)  resolved 251,311 -> 245,184 (-6,127)
 *   tight scope   (count > 1)                              bindFAIL 0 -> 1,687, because the arbiter's
 *                                                          evidence map had no entry for a BARE relative
 *                                                          target and refuted the claim (gate fixed)
 *   shipped       (tight scope + the map fix)              resolved unchanged, ambiguous -1,788,
 *                                                          bindOK +1,788, bindFAIL 0
 *
 *   A  AMBIGUOUS LEAF   `urlparse` declared 2x project-wide -> importedBinding {".utils", "urlparse"}
 *   B  UNIQUE LEAF      declared once -> NO claim (that row resolves by name)
 *   C  ABSENT FROM THE INDEX  count 0 -> NO claim: the index's declaration spec records FEWER names than
 *                       the analyzer publishes, so "absent" does NOT mean the model cannot answer, and
 *                       the loose version that claimed these took 6,127 resolutions away
 *   D  NO INDEX         completeness absent -> NO claim (fail-closed)
 *   E  DECLARED HERE    a name this file declares -> NO claim
 *
 * Usage: bun run validation/m14/fixtures/python/relative-import-claim-index-scoped.mts
 */
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dir ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")

const SRC = [
  "from .utils import urlparse",
  "from .utils import unique_name",
  "from .utils import absent_name",
  "",
  "def declared_here():",
  "    return 1",
  "",
  "def use_all(v):",
  "    urlparse(v)",
  "    unique_name(v)",
  "    absent_name(v)",
  "    declared_here()",
  "",
].join("\n")

type Rel = { type: string; target: string; metadata: Record<string, any> }
type Check = { id: string; ok: boolean; detail: string }
const checks: Check[] = []
const expect = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail })

const mkIndex = (counts: Record<string, number>, complete: boolean | undefined) => ({
  complete,
  typeKinds: new Map<string, string>(),
  typeMembers: new Map<string, Set<string>>(),
  typeBases: new Map<string, string[]>(),
  symbolNames: new Set(Object.keys(counts)),
  modules: new Set(["pkg"]),
  symbolCounts: new Map(Object.entries(counts)),
  damagedFiles: new Set<string>(),
  stats: { files: 1, damaged: 0 },
})

async function main(): Promise<number> {
  const engine: any = await import("../../../../src/ast/engine")
  const analyzerMod: any = await import("../../../../src/ast/real-python-analyzer")
  const parser = await engine.ASTEngine.getParser("python")
  const analyzer = new analyzerMod.RealPythonAnalyzer()
  const file = path.join(ROOT, ".tmp-py", "probe-relative-scoped", "mod.py")

  const run = async (index: any) => {
    const tree = parser.parse(SRC)
    if (!tree) throw new Error("parse returned no tree")
    const res = await analyzer.analyze(tree.rootNode, SRC, file, index === null ? {} : { projectIndex: index })
    return (res.relationships ?? []).filter((r: any) => String(r.type) === "calls") as Rel[]
  }

  const rows = await run(mkIndex({ urlparse: 2, unique_name: 1, declared_here: 1 }, true))
  const byTarget = (t: string) => rows.find((r) => String(r.target) === t)

  const a = byTarget("urlparse")
  expect(
    "A/an-ambiguous-relative-binding-is-claimed",
    a !== undefined && a.metadata?.importedBinding?.specifier === ".utils" && a.metadata?.importedBinding?.binding === "urlparse",
    `urlparse (declared twice) must carry importedBinding {.utils, urlparse}; got ${JSON.stringify(a?.metadata)}`,
  )

  const b = byTarget("unique_name")
  expect(
    "B/a-unique-leaf-keeps-its-name-resolution",
    b !== undefined && b.metadata?.importedBinding === undefined,
    `unique_name is declared once -> NO claim; got ${JSON.stringify(b?.metadata)}`,
  )

  const c = byTarget("absent_name")
  expect(
    "C/a-name-absent-from-the-index-is-not-claimed",
    c !== undefined && c.metadata?.importedBinding === undefined,
    `absent_name has no index count -> NO claim (the loose version took 6,127 resolutions here); got ${JSON.stringify(c?.metadata)}`,
  )

  const e = byTarget("declared_here")
  expect(
    "E/a-name-this-file-declares-is-never-claimed",
    e !== undefined && e.metadata?.importedBinding === undefined,
    `declared_here is declared in this file -> NO claim; got ${JSON.stringify(e?.metadata)}`,
  )

  const noIndex = await run(mkIndex({ urlparse: 2 }, undefined))
  expect(
    "D/an-index-nobody-stated-is-a-no-op",
    noIndex.every((r) => r.metadata?.importedBinding === undefined),
    `with completeness unstated nothing may be claimed; got ${JSON.stringify(noIndex.map((r) => r.metadata?.importedBinding))}`,
  )

  const failed = checks.filter((x) => !x.ok)
  for (const x of checks) console.log(`${x.ok ? "PASS" : "FAIL"}  ${x.id}${x.ok ? "" : `\n        ${x.detail}`}`)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

process.exit(await main())
