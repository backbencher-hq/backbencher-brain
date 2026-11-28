/**
 * A CONDITIONAL IMPORT PROVES ITS NAME INSIDE ITS OWN BLOCK — the pinned probe for PY-D42.
 *
 * THE REFUSAL THAT WAS TOO WIDE. `conditionalImportBindings` refuses an import-evidence claim for
 * every name bound under a runtime-selected branch (`if`/`try`/`match`), because the binding is not
 * proof that EVERY execution binds that specifier. True — but not about a use INSIDE the block that
 * binds the name. `ansible/_internal/_yaml/_loader.py` writes
 *
 *     if HAS_LIBYAML:
 *         from yaml.cyaml import CParser
 *         class _Parser(CParser): ...
 *     else:
 *         from yaml.reader import Reader
 *         ...
 *         class _Parser(Reader, Scanner, Parser, Composer): ...
 *
 * where every base is imported in the SAME branch that uses it, and the lane measured those rows
 * unresolved (`CParser`, `Reader`, `Scanner`, `Composer`) — plus `action_type` and
 * `TraversableResources` elsewhere — for a reason that did not apply to them.
 *
 * WHAT THIS PROBE PINS:
 *
 *   A  INSIDE THE BLOCK      `from ext import Thing` under `if FLAG:` and `class A(Thing)` in the
 *                            same branch -> the `extends` row carries the imported-name claim.
 *   B  OUTSIDE THE BLOCK     `class B(Thing)` AFTER the block -> NO claim. The refusal the rule was
 *                            built for is preserved, because there the specifier is not proven.
 *   C  CONTROL               an UNCONDITIONAL `from ext2 import Other` -> claim (the normal path).
 *   D  SECOND BRANCH         `else:` binds a different specifier, and a class in that branch claims
 *                            ITS OWN specifier — the range is per-binding, not per-statement.
 *
 * Usage: bun run validation/m14/fixtures/python/conditional-import-claim.mts
 * Exit 0 iff every assertion holds; 1 otherwise.
 */
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dir ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")

const SRC = [
  "from ext2 import Other",
  "",
  "if FLAG:",
  "    from ext_one import Thing",
  "",
  "    class A(Thing):",
  "        pass",
  "",
  "else:",
  "    from ext_two import Thing",
  "",
  "    class A2(Thing):",
  "        pass",
  "",
  "class B(Thing):",   // OUTSIDE both branches: the conditional binding is not proof here
  "    pass",
  "",
  "class C(Other):",   // unconditional import: the ordinary path
  "    pass",
  "",
].join("\n")

type Rel = { type: string; target: string; source: string; metadata: Record<string, any> }
type Check = { id: string; ok: boolean; detail: string }
const checks: Check[] = []
const expect = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail })

async function main(): Promise<number> {
  const engine: any = await import("../../../../src/ast/engine")
  const analyzerMod: any = await import("../../../../src/ast/real-python-analyzer")
  const parser = await engine.ASTEngine.getParser("python")
  const analyzer = new analyzerMod.RealPythonAnalyzer()
  const file = path.join(ROOT, ".tmp-py", "probe-conditional", "cond.py")
  const tree = parser.parse(SRC)
  if (!tree) throw new Error("parse returned no tree")
  const res = await analyzer.analyze(tree.rootNode, SRC, file, {})
  const extendsRows: Rel[] = (res.relationships ?? []).filter((r) => r.type === "extends")
  const bySource = (src: string) => extendsRows.find((r) => r.source === src)

  const a = bySource("A")
  expect(
    "A/inside-the-block-claims",
    a !== undefined && a.target === "Thing" && a.metadata?.isExternalTarget === true && a.metadata?.externalSpecifier === "ext_one",
    `class A(Thing) inside \`if FLAG:\` must carry imported-name/ext_one; got ${JSON.stringify(a && { target: a.target, md: a.metadata })}`,
  )

  const a2 = bySource("A2")
  expect(
    "D/second-branch-claims-its-own-specifier",
    a2 !== undefined && a2.metadata?.isExternalTarget === true && a2.metadata?.externalSpecifier === "ext_two",
    `class A2(Thing) in \`else:\` must claim ext_two (its OWN binding), not ext_one; got ${JSON.stringify(a2 && a2.metadata)}`,
  )

  const b = bySource("B")
  expect(
    "B/outside-the-block-is-refused",
    b !== undefined && b.metadata?.isExternalTarget !== true,
    `class B(Thing) AFTER the branch must carry NO claim — the conditional binding proves nothing there; got ${JSON.stringify(b && b.metadata)}`,
  )

  const c = bySource("C")
  expect(
    "C/unconditional-import-still-claims",
    c !== undefined && c.metadata?.isExternalTarget === true && c.metadata?.externalSpecifier === "ext2",
    `class C(Other) is the control: an unconditional import must claim ext2; got ${JSON.stringify(c && c.metadata)}`,
  )

  const failed = checks.filter((c) => !c.ok)
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : `\n        ${c.detail}`}`)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

process.exit(await main())
