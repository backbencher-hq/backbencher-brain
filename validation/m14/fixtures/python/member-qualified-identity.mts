/**
 * A MEMBER'S QUALIFIED IDENTITY IS PUBLISHED — the pinned probe for the `contains` residual.
 *
 * THE DEFECT. `contains` for a member whose name is a RESERVED endpoint (`default`, `exports`,
 * `unknown`, the dunders) is spelled `Owner.member` — `qualifyReservedEndpoint`, which fixed a real
 * collision between a member literally named `unknown` and the indexer's synthetic-scope list (PY-23).
 * But nothing published `Owner.member` as a DECLARATION: the member symbol carried
 * `name: "default"` + `ownerName: "LegacyControllerJSONEncoder"` and NO qualified identity, so the
 * edge's target named a path no symbol answered to and the row could not resolve anywhere.
 *
 * MEASURED BEFORE THE FIX, whole population: 53 `contains` rows unresolved; a corpus walk found 52
 * such targets and **52 of 52** have a member symbol in their own file — the target was right and
 * the declaration it named was never published. Every other analyzer in this tree publishes the
 * qualified identity; python was the lane with the qualified TARGET and no qualified IDENTITY.
 *
 * WHAT THIS PROBE PINS:
 *
 *   A  a member symbol carries `qualifiedName` = `Owner.member`, on methods AND class-body bindings
 *   B  the reserved-endpoint `contains` target equals that qualified name, so the row names a
 *      declaration rather than a spelling nothing answers to
 *   C  a MODULE-level symbol does NOT gain one — a module is the scope, and inventing an identity
 *      for it would alias a second key for every module-level name
 *   D  a non-reserved member keeps its BARE `contains` target (the qualification is not a blanket
 *      rewrite: 135,605 of the 135,658 `contains` rows are bare and resolve at 100%)
 *
 * Usage: bun run validation/m14/fixtures/python/member-qualified-identity.mts
 * Exit 0 iff every assertion holds; 1 otherwise.
 */
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dir ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")

const SRC = [
  "class Encoder:",
  "    def default(self, o):",          // reserved member name -> contains target is qualified
  "        return o",
  "",
  "    def plain(self):",                // non-reserved -> contains target stays bare
  "        return 1",
  "",
  "    marker = 3",                      // a non-reserved class binding -> NO identity, bare target
  "    exports = 3",                     // a RESERVED class binding -> qualified identity
  "",
  "def module_level():",                 // module scope: no qualified identity
  "    return 2",
  "",
].join("\n")

type Sym = { name: string; kind: string; ownerName?: string; qualifiedName?: string }
type Rel = { type: string; target: string; source: string }
type Check = { id: string; ok: boolean; detail: string }
const checks: Check[] = []
const expect = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail })

async function main(): Promise<number> {
  const engine: any = await import("../../../../src/ast/engine")
  const analyzerMod: any = await import("../../../../src/ast/real-python-analyzer")
  const parser = await engine.ASTEngine.getParser("python")
  const analyzer = new analyzerMod.RealPythonAnalyzer()
  const file = path.join(ROOT, ".tmp-py", "probe-qualified", "enc.py")
  const tree = parser.parse(SRC)
  if (!tree) throw new Error("parse returned no tree")
  const res = await analyzer.analyze(tree.rootNode, SRC, file, {})
  const symbols: Sym[] = res.symbols ?? []
  const rels: Rel[] = res.relationships ?? []
  const find = (name: string) => symbols.find((s) => s.name === name)

  const def = find("default")
  expect(
    "A/method-carries-qualified-name",
    def?.qualifiedName === "Encoder.default",
    `method symbol must carry qualifiedName Encoder.default; got ${JSON.stringify(def)}`,
  )
  const exportsSym = find("exports")
  expect(
    "A/reserved-class-binding-carries-qualified-name",
    exportsSym?.qualifiedName === "Encoder.exports",
    `a class-body binding named with a RESERVED endpoint must carry Encoder.exports; got ${JSON.stringify(exportsSym)}`,
  )
  // THE NARROWING, PINNED AS A REFUSAL. Publishing an identity for EVERY member closed the same 53
  // rows and ALSO moved 131 `decorates` rows on the whole population, ~104 of them through a
  // name-model coincidence (`@register.init` matching a class named `register` in ANOTHER file).
  // So a non-reserved member gets NO identity, exactly as a non-reserved member's `contains` target
  // stays bare.
  const marker = find("marker")
  expect(
    "A/non-reserved-binding-carries-no-identity",
    marker !== undefined && marker.qualifiedName === undefined,
    `a non-reserved class binding must NOT carry a qualified identity; got ${JSON.stringify(marker?.qualifiedName)}`,
  )

  const containsDefault = rels.filter((r) => r.type === "contains" && r.target === "Encoder.default")
  expect(
    "B/reserved-contains-target-names-that-identity",
    containsDefault.length === 1 && containsDefault[0].source === "Encoder",
    `contains Encoder -> Encoder.default must be emitted; got ${JSON.stringify(rels.filter((r) => r.type === "contains"))}`,
  )
  expect(
    "B/the-target-is-a-published-declaration",
    containsDefault.length === 1 && symbols.some((s) => s.qualifiedName === containsDefault[0].target),
    "the contains target must equal some symbol's qualifiedName, i.e. name a declaration",
  )

  const plain = rels.filter((r) => r.type === "contains" && r.target === "plain")
  expect(
    "D/non-reserved-target-stays-bare",
    plain.length === 1,
    `contains Encoder -> plain must stay BARE (not Encoder.plain); got ${JSON.stringify(rels.filter((r) => r.type === "contains"))}`,
  )

  const moduleLevel = find("module_level")
  expect(
    "C/module-level-symbol-has-no-qualified-name",
    moduleLevel !== undefined && (moduleLevel.qualifiedName === undefined || moduleLevel.qualifiedName === "module_level"),
    `a module-level symbol must NOT invent an owner-qualified name; got ${JSON.stringify(moduleLevel)}`,
  )

  const failed = checks.filter((c) => !c.ok)
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : `\n        ${c.detail}`}`)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

process.exit(await main())
