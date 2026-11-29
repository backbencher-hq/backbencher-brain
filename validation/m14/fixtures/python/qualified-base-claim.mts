/**
 * THE QUALIFIED BASE IS CLAIMED ONLY WHERE THE INDEX PROVES IT AMBIGUOUS — the probe for PY-D47.
 *
 * `class LegacyControllerJSONEncoder(_legacy.Encoder)` writes the base QUALIFIED and the analyzer keeps
 * that spelling in `metadata.qualified`. Measured over the whole population: 1,461 of 2,640 ambiguous
 * `extends` rows are qualified — the evidence was published and unused.
 *
 * WHY THE INDEX IS REQUIRED. An import-evidence claim is AUTHORITATIVE over the name model at the
 * arbiter (PY-D43 measured the price: −73,291 resolutions when claims landed on rows the model had
 * answered). So a claim may only ride on rows the model CANNOT answer, and the only way a per-file
 * analyzer knows that is the project's own declaration count.
 *
 * A  AMBIGUOUS LEAF   `Encoder` declared 3x project-wide -> the qualified base carries
 *                     `importedBinding {specifier, binding}`
 * B  UNIQUE LEAF      `Unique` declared once -> NO claim: that row resolves by name, and a claim would
 *                     replace a resolution with a binding
 * C  NO INDEX         completeness absent -> NO claim (fail-closed)
 * D  BARE BASE        `class C(Encoder)` with no dotted base -> NO claim: there is no qualifier to
 *                     name, which is the 1,179-row half of the population
 * E  DECLARED HERE    a base this FILE declares -> NO claim, regardless of the project count
 *
 * Usage: bun run validation/m14/fixtures/python/qualified-base-claim.mts
 */
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dir ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")

const SRC = [
  "import pkg._legacy as _legacy",
  "from pkg.utils import Unique",
  "from pkg.owner import OwnerClass",
  "",
  "class Local:",
  "    pass",
  "",
  "class A(_legacy.Encoder):",
  "    pass",
  "",
  "class B(Unique):",
  "    pass",
  "",
  "class C(Encoder):",
  "    pass",
  "",
  "class D(Local):",
  "    pass",
  "",
  "class F(_legacy.Single):",   // QUALIFIED base whose leaf is declared ONCE project-wide
  "    pass",
  "",
  "class G(OwnerClass.Inner):", // QUALIFIED base whose root is an imported CLASS, not a module
  "    pass",
  "",
].join("\n")

type Rel = { type: string; target: string; source: string; metadata: Record<string, any> }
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
  const file = path.join(ROOT, ".tmp-py", "probe-qualified-base", "mod.py")

  const run = async (index: any) => {
    const tree = parser.parse(SRC)
    if (!tree) throw new Error("parse returned no tree")
    const res = await analyzer.analyze(tree.rootNode, SRC, file, index === null ? {} : { projectIndex: index })
    return (res.relationships ?? []).filter((r: any) => String(r.type) === "extends") as Rel[]
  }

  const ambiguous = await run(mkIndex({ Encoder: 3, Unique: 1, Local: 1, Single: 1, Inner: 2 }, true))
  const bySource = (rows: Rel[], s: string) => rows.find((r) => r.source === s)

  const a = bySource(ambiguous, "A")
  expect(
    "A/qualified-base-on-an-ambiguous-leaf-claims",
    // EITHER true statement is acceptable here: the earlier import-evidence pass already claims a
    // dotted route whose root is an imported module (`imported-module-member`), and this pass adds the
    // receiver-position binding where that one refuses. What must NOT happen is an unclaimed ambiguous
    // base — the assertion is "carries a claim that names pkg._legacy", not "carries my claim".
    a !== undefined &&
      ((a.metadata?.receiverImport?.specifier === "pkg._legacy" && a.metadata?.receiverImport?.binding === "_legacy") ||
        (a.metadata?.isExternalTarget === true && a.metadata?.externalSpecifier === "pkg._legacy")),
    "A must carry receiverImport {pkg._legacy, _legacy} - the RECEIVER binding, because `import pkg._legacy as _legacy` binds _legacy and not Encoder; got " + JSON.stringify(a?.metadata),
  )

  const b = bySource(ambiguous, "B")
  expect(
    "B/a-unique-leaf-keeps-its-name-resolution",
    b !== undefined && b.metadata?.receiverImport === undefined,
    `B (Unique declared once) must carry NO claim; got ${JSON.stringify(b?.metadata)}`,
  )

  const c = bySource(ambiguous, "C")
  expect(
    "D/a-bare-base-names-no-qualifier",
    c !== undefined && c.metadata?.receiverImport === undefined,
    `C(Encoder) is BARE -> NO claim; got ${JSON.stringify(c?.metadata)}`,
  )

  const d = bySource(ambiguous, "D")
  expect(
    "E/a-base-this-file-declares-is-never-claimed",
    d !== undefined && d.metadata?.receiverImport === undefined,
    `D(Local) is declared here -> NO claim; got ${JSON.stringify(d?.metadata)}`,
  )

  const f = bySource(ambiguous, "F")
  expect(
    "F/a-qualified-base-on-a-unique-leaf-is-not-claimed",
    f !== undefined && f.metadata?.receiverImport === undefined,
    `F(_legacy.Single) with Single declared once -> NO claim; got ${JSON.stringify(f?.metadata)}`,
  )

  const g = bySource(ambiguous, "G")
  expect(
    "G/root-must-be-a-module-not-a-class",
    g !== undefined && g.metadata?.receiverImport === undefined,
    "G(OwnerClass.Inner) writes an attribute of an imported CLASS -> NO claim; got " + JSON.stringify(g?.metadata),
  )

  const noIndex = await run(mkIndex({ Encoder: 3, Unique: 1, Local: 1, Single: 1, Inner: 2 }, undefined))
  expect(
    "C/an-index-nobody-stated-is-a-no-op",
    noIndex.every((r) => r.metadata?.receiverImport === undefined),
    `with completeness unstated nothing may be claimed; got ${JSON.stringify(noIndex.map((r) => r.metadata?.receiverImport))}`,
  )

  const failed = checks.filter((c) => !c.ok)
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : `\n        ${c.detail}`}`)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

process.exit(await main())
