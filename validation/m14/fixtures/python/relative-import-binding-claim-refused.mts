/**
 * THE RELATIVE-IMPORT BINDING CLAIM IS REFUSED, AND HERE IS THE PRICE THAT REFUSED IT (PY-D43).
 *
 * THE LEVER. A row whose target is a name this file binds with a RELATIVE import (`from .utils
 * import urlparse`) names something no declaration in this file answers to, because the declaration
 * lives in another file of the same project. The `importedBinding` claim is the instrument built for
 * exactly that shape — the arbiter verifies it from the RUN's import edges — so it was implemented,
 * with the gate taught that a bare import target is a bound name (it had recorded only `module:item`
 * targets, which is why an earlier round saw a refutation risk).
 *
 * THE PRICE, MEASURED ON THE WHOLE POPULATION (11,489 files, `python-gate-relative-claim-2026-11-27.log`):
 *
 *     resolved      578,077  ->  504,786      (-73,291)
 *     ambiguous     368,156  ->  346,602
 *     unresolved    208,495  ->  205,481      ( -3,014)
 *     bindOK         13,046  ->   14,767      ( +1,721)
 *     extFAIL            0   ->        0      (unchanged)
 *
 * The claim closed ~3,000 unresolved rows and TOOK 73,291 RESOLUTIONS. It is not additive the way the
 * other claims are: the arbiter reads an `importedBinding` claim as authoritative over the name model
 * (deliberately — a claim verified from evidence outranks a count), so a row that resolved by name now
 * reports `bindOK` instead. Trading 73,291 resolutions for 3,014 claims breaks this lane's first rule
 * (`resolved must not fall`), so the emission was REVERTED rather than narrowed: a per-file analyzer
 * cannot tell which of those rows the name model would have answered.
 *
 * WHAT THIS PROBE PINS, THEN: the refusal itself. If someone re-introduces the emission, this fails and
 * names the measurement that refused it. The gate-side improvement (a bare import target is recorded as
 * a bound name) was kept — it is inert on its own and only ever REMOVES a false refutation.
 *
 *   A  a bare relative binding carries NO importedBinding claim
 *   B  an aliased relative binding carries none either
 *   C  the ordinary imported-name claim on an ABSOLUTE import still works (the control: the pass that
 *      was reverted must not have taken the working mechanisms with it)
 *
 * Usage: bun run validation/m14/fixtures/python/relative-import-binding-claim-refused.mts
 */
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dir ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..", "..", "..")

const SRC = [
  "from .utils import urlparse",
  "from ._types import thing as _is_prepared",
  "from ext import Other",
  "",
  "def use_bare():",
  "    return urlparse('x')",       // A
  "",
  "def use_alias():",
  "    _is_prepared()",             // B
  "",
  "def use_absolute():",
  "    return Other()",             // C: control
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
  const file = path.join(ROOT, ".tmp-py", "probe-relative-refused", "rel.py")
  const tree = parser.parse(SRC)
  if (!tree) throw new Error("parse returned no tree")
  const res = await analyzer.analyze(tree.rootNode, SRC, file, {})
  const rels: Rel[] = res.relationships ?? []
  const find = (type: string, target: string) => rels.find((r) => r.type === type && r.target === target)

  const bare = find("calls", "urlparse")
  expect(
    "A/bare-relative-binding-carries-no-claim",
    bare !== undefined && bare.metadata?.importedBinding === undefined,
    `calls urlparse must carry NO importedBinding (refused at -73,291 resolutions); got ${JSON.stringify(bare?.metadata)}`,
  )

  const aliased = find("calls", "_is_prepared")
  expect(
    "B/aliased-relative-binding-carries-no-claim",
    aliased !== undefined && aliased.metadata?.importedBinding === undefined,
    `calls _is_prepared must carry NO importedBinding; got ${JSON.stringify(aliased?.metadata)}`,
  )

  const other = find("calls", "Other")
  expect(
    "C/control-an-absolute-import-still-claims",
    other !== undefined && other.metadata?.isExternalTarget === true,
    `calls Other (absolute import) must still carry its imported-name claim; got ${JSON.stringify(other?.metadata)}`,
  )

  const failed = checks.filter((c) => !c.ok)
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : `\n        ${c.detail}`}`)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

process.exit(await main())
