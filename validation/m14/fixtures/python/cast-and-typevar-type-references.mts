/**
 * THE TWO CALL POSITIONS THAT NAME A TYPE — the pinned probe for PY-D44.
 *
 * `cast(Foo, x)` and `TypeVar("T", bound=Foo)` write a type as an ARGUMENT, so the annotation walk
 * never sees it. Measured on the whole corpus: **1,103 `cast(` calls, 302 of them naming a bare
 * non-primitive identifier**, and 332 `TypeVar(` calls — every one produced no `references` edge at
 * all, so a consumer asking "what types does this module name" was blind to a third of its casts.
 *
 * WHAT THIS PROBE PINS, both directions:
 *
 *   A  CAST             `cast(Payload, v)` under `from typing import cast` -> references Payload,
 *                       reason `cast-type`, line at the ARGUMENT
 *   B  TYPEVAR BOUND    `TypeVar("T", bound=Payload)` -> references Payload, reason `typevar-bound`
 *   C  TYPEVAR CONSTRAINT  `TypeVar("T", Payload, Other)` -> BOTH are types
 *   D  NAMESPACE ALIAS  `import typing as t` + `t.cast(Payload, v)` -> same rule, proven from the
 *                       import, not from the spelling
 *   E  REFUSED: not typing's   a PROJECT function named `cast` proves nothing -> no edge
 *   F  REFUSED: primitives and the string form  `cast(str, v)` and `cast("Payload", v)` -> no edge
 *   G  REFUSED: the keyword LABEL  `TypeVar("T", bound=Payload, covariant=True)` publishes `Payload`
 *                       and never `bound` or `covariant` (the round-6 rule, still enforced here)
 *
 * Usage: bun run validation/m14/fixtures/python/cast-and-typevar-type-references.mts
 */
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dir ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")

const SRC = [
  "from typing import cast, TypeVar",
  "import typing as t",
  "",
  "class Payload:",
  "    pass",
  "",
  "class Other:",
  "    pass",
  "",
  "def project_cast(v):",          // a PROJECT function with the same name: not typing's
  "    return v",
  "",
  "def a(d):",
  "    return cast(Payload, d)",   // A: line 15
  "",
  "T = TypeVar(\"T\", bound=Payload)",            // B: line 17
  "U = TypeVar(\"U\", Payload, Other)",           // C: line 18
  "",
  "def d_fn(v):",
  "    return t.cast(Payload, v)", // D: line 21
  "",
  "def e_fn(v):",
  "    return project_cast(Payload, v)", // E: line 24 - project cast, NO edge
  "",
  "def f_fn(v):",
  "    cast(str, v)",              // F: primitive
  "    cast(\"Payload\", v)",       // F: string form
  "    return v",
  "",
  "V = TypeVar(\"V\", bound=Payload, covariant=True)",  // G: line 32
  "",
].join("\n")

// A SECOND FILE WITH NO typing IMPORT AT ALL: its own `cast` must prove nothing, which is the check
// that a binding-proof mutation cannot survive.
const SRC_NO_TYPING = [
  "class Payload:",
  "    pass",
  "",
  "def cast(a, b):",
  "    return b",
  "",
  "def h(v):",
  "    return cast(Payload, v)",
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
  const file = path.join(ROOT, ".tmp-py", "probe-cast", "cast.py")
  const tree = parser.parse(SRC)
  if (!tree) throw new Error("parse returned no tree")
  const res = await analyzer.analyze(tree.rootNode, SRC, file, {})
  const refs: Rel[] = (res.relationships ?? []).filter((r) => r.type === "references")
  const at = (line: number) => refs.filter((r) => Number(r.line_number ?? 0) === line)
  const targets = (line: number) => at(line).map((r) => String(r.target)).sort()

  expect("A/cast-emits-the-type", targets(14).join(",") === "Payload", `line 14 (cast) -> ${JSON.stringify(targets(14))}`)
  expect("A/reason-is-cast-type", at(14)[0]?.metadata?.reasonCode === "cast-type", `reason: ${JSON.stringify(at(14)[0]?.metadata)}`)
  expect("B/typevar-bound-emits-the-type", targets(16).join(",") === "Payload", `line 16 (TypeVar bound=) -> ${JSON.stringify(targets(16))}`)
  // THE CONSTRAINTS ARE TYPES TOO, and `Payload` is already published at line 16 — the emitter dedupes
  // one row per (source, type name), the same rule annotations follow, so the constraint that repeats
  // it is not a second row. `Other` is new and lands at its own line.
  expect("C/typevar-constraints-emit-the-new-one", targets(17).join(",") === "Other", `line 17 (constraints) -> ${JSON.stringify(targets(17))}`)
  expect("C/the-repeated-constraint-shares-the-first-row", targets(16).join(",") === "Payload", `line 16 -> ${JSON.stringify(targets(16))}`)
  expect("D/namespace-alias-is-proven", targets(20).join(",") === "Payload", `line 20 (t.cast) -> ${JSON.stringify(targets(20))}`)
  expect("E/a-project-cast-is-not-typing", targets(23).length === 0, `line 23 (project cast) must emit NOTHING -> ${JSON.stringify(targets(23))}`)
  expect(
    "F/primitive-and-string-forms-are-refused",
    refs.every((r) => String(r.target) !== "str" && String(r.target) !== "Payload\"") && at(26).length === 0 && at(27).length === 0,
    `primitives and string forms must not be published; got ${JSON.stringify(refs.map((r) => [r.target, r.line_number]))}`,
  )
  expect(
    "G/keyword-labels-are-not-types",
    refs.every((r) => String(r.target) !== "bound" && String(r.target) !== "covariant" && String(r.target) !== "True"),
    `the keyword LABEL and its boolean must never be published; got ${JSON.stringify(refs.map((r) => r.target))}`,
  )
  // THE SAME DEDUPE AGAIN, stated rather than left to look like a hole: line 30's `Payload` is the
  // MODULE source's type `Payload`, which line 16 already published for that source. One row per
  // (source, type name) is the rule annotations follow too, so there is no second row here — and the
  // row that exists is the one a consumer reads.
  expect(
    "G/the-bound-value-is-the-module-row-already-published",
    targets(30).length === 0 && refs.some((r) => String(r.target) === "Payload" && Number(r.line_number ?? 0) === 16),
    `line 30 is deduped into the module's Payload row at 16; got ${JSON.stringify(refs.map((r) => [r.target, r.line_number]))}`,
  )

  // H: the binding proof, in a file that has no typing import to prove it with
  const tree2 = parser.parse(SRC_NO_TYPING)
  const res2 = await analyzer.analyze(tree2.rootNode, SRC_NO_TYPING, path.join(ROOT, ".tmp-py", "probe-cast", "no_typing.py"), {})
  const refs2 = (res2.relationships ?? []).filter((r: any) => r.type === "references")
  expect(
    "H/a-cast-nobody-imported-from-typing-proves-nothing",
    refs2.length === 0,
    `a file with no typing import must publish NO references at all; got ${JSON.stringify(refs2.map((r: any) => r.target))}`,
  )

  // I: a `cast` imported from a module that is NOT typing — the binding proof, in the shape a fixture
  // can actually falsify (`from mylib import cast` puts a specifier in the map, so a guard that only
  // checked the SPELLING would accept it).
  const SRC_OTHER_MODULE = [
    "from mylib import cast",
    "",
    "class Payload:",
    "    pass",
    "",
    "def i_fn(v):",
    "    return cast(Payload, v)",
    "",
  ].join("\n")
  const tree3 = parser.parse(SRC_OTHER_MODULE)
  const res3 = await analyzer.analyze(tree3.rootNode, SRC_OTHER_MODULE, path.join(ROOT, ".tmp-py", "probe-cast", "other.py"), {})
  const refs3 = (res3.relationships ?? []).filter((r: any) => r.type === "references")
  expect(
    "I/a-cast-imported-from-another-module-proves-nothing",
    refs3.length === 0,
    `\`from mylib import cast\` must publish NO references; got ${JSON.stringify(refs3.map((r: any) => r.target))}`,
  )

  const failed = checks.filter((c) => !c.ok)
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : `\n        ${c.detail}`}`)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

process.exit(await main())
