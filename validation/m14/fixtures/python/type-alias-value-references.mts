/**
 * A PEP 695 ALIAS NAMES A TYPE IN ITS VALUE — the pinned probe for PY-D45.
 *
 * `type Vec = list[Payload]` publishes the SYMBOL `Vec` (kind `type`) and, before this rule, no
 * relationship at all: 15 aliases in 4 corpus files, and the classes they name read as unused because
 * the only place naming them was this value.
 *
 * THE SHAPE THAT MAKES IT EASY TO GET WRONG: the statement carries TWO `type` children — the alias
 * NAME first, the VALUE second — and the annotation reader returns the FIRST. Reading `typeClauseOf`
 * here would publish a class referencing its own alias, the exact fabrication the class-header rule
 * exists to stop. The value is therefore the LAST `type` child.
 *
 *   A  VALUE          `type Vec = list[Payload]` -> references Payload at the value's line
 *   B  DIRECT VALUE   `type Plain = Payload` -> references Payload
 *   C  NO SELF-EDGE   the alias NAME (`Vec`, `Plain`) is never a reference target
 *   D  SCOPED         an alias inside a class body is attributed to that CLASS, not to the module
 *   E  PARAMETERS     `type Pair[T] = tuple[T, Payload]` names `T` like any other type position (the
 *                     analyzer publishes every name it sees there, the same rule annotations follow)
 *
 * Usage: bun run validation/m14/fixtures/python/type-alias-value-references.mts
 */
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dir ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")

const SRC = [
  "class Payload:",
  "    pass",
  "",
  "type Vec = list[Payload]",        // A: line 4
  "type Plain = Payload",            // B: line 5
  "",
  "class Holder:",
  "    type Inner = Payload",        // D: line 8
  "",
  "type Pair[T] = tuple[T, Payload]",  // E: line 10
  "",
].join("\n")

type Rel = { type: string; target: string; source: string; line_number?: number; metadata: Record<string, any> }
type Check = { id: string; ok: boolean; detail: string }
const checks: Check[] = []
const expect = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail })

async function main(): Promise<number> {
  const engine: any = await import("../../../../src/ast/engine")
  const analyzerMod: any = await import("../../../../src/ast/real-python-analyzer")
  const parser = await engine.ASTEngine.getParser("python")
  const analyzer = new analyzerMod.RealPythonAnalyzer()
  const file = path.join(ROOT, ".tmp-py", "probe-alias", "aliasmod.py")
  const tree = parser.parse(SRC)
  if (!tree) throw new Error("parse returned no tree")
  const res = await analyzer.analyze(tree.rootNode, SRC, file, {})
  const refs: Rel[] = (res.relationships ?? []).filter((r) => r.type === "references")
  const at = (line: number) => refs.filter((r) => Number(r.line_number ?? 0) === line).map((r) => String(r.target)).sort()

  expect("A/value-references-the-named-type", at(4).join(",") === "Payload,list", `line 4 -> ${JSON.stringify(at(4))}`)
  expect("A/reason-is-the-alias-value", refs.find((r) => Number(r.line_number ?? 0) === 4)?.metadata?.reasonCode === "type-alias-value", `reason: ${JSON.stringify(refs.find((r) => Number(r.line_number ?? 0) === 4)?.metadata)}`)
  // THE DEDUPE AGAIN, and it is the same rule annotations follow: one row per (source, type name).
  // `Payload` was published at line 4 for the module source, so line 5 adds nothing — and the row a
  // consumer reads is the one that exists.
  expect(
    "B/a-type-already-published-is-not-a-second-row",
    at(5).length === 0 && refs.some((r) => String(r.target) === "Payload" && Number(r.line_number ?? 0) === 4),
    `line 5 is deduped into the module's Payload row at 4; got ${JSON.stringify(refs.map((r) => [r.target, r.line_number]))}`,
  )
  expect(
    "C/the-alias-name-is-never-a-target",
    refs.every((r) => String(r.target) !== "Vec" && String(r.target) !== "Plain" && String(r.target) !== "Inner"),
    `the declared alias name must never be published as a reference; targets: ${JSON.stringify(refs.map((r) => r.target))}`,
  )
  const inner = refs.filter((r) => Number(r.line_number ?? 0) === 8)
  expect(
    "D/an-alias-in-a-class-is-attributed-to-the-class",
    inner.length === 1 && inner[0].source === "Holder" && String(inner[0].target) === "Payload",
    `line 8 must be Holder -> Payload; got ${JSON.stringify(inner.map((r) => [r.source, r.target]))}`,
  )
  expect(
    "E/the-type-parameter-is-published-with-the-value",
    at(10).join(",") === "T,tuple",
    `line 10 -> ${JSON.stringify(at(10))} (Payload is deduped into the row at line 4)`,
  )

  const failed = checks.filter((c) => !c.ok)
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : `\n        ${c.detail}`}`)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

process.exit(await main())
