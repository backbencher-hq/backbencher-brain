/**
 * ERROR-REGION EMISSION — the policy this analyzer STATES, enforced.
 *
 * The lane doc's limitation #9 says: *"Parse damage inside an `ERROR` region
 * publishes nothing … this analyzer's error policy is to publish what survived
 * the parse, not what the recovery invented."* That was FALSE. The traversal
 * emitted from nodes under an `ERROR`/missing node exactly as from well-formed
 * ones, and the recovery for a bad expression can even place the recovered
 * FRAGMENT as a SIBLING of the ERROR (`=> ERROR(o case) Point(…)` — `Point(…)` is
 * not inside the ERROR node), so suppressing only the ERROR subtree is not
 * enough.
 *
 * The fix suppresses relationships from (a) any node at or under an `ERROR` /
 * missing node and (b) any `function_body`/`block` that carries a DIRECT ERROR
 * child — the damaged unit is the body, and its rows are the recovery's
 * invention. Symbols are untouched: the symbol pass is separate and the
 * primary-constructor watchdog pins its recovery shape.
 *
 * WHY A SCRIPT AND NOT A FIXTURE: the point is a file the Dart compiler REJECTS.
 * A `.dart` fixture in the suite would be parsed by every corpus instrument that
 * walks that directory, and an intentionally broken source in the suite is a
 * different thing from a broken source in the corpus. This script owns the
 * control the claim needs.
 *
 * Run: `npx tsx validation/m14/fixtures/dart/error-region-emission.ts`
 * Exit: 0 pass · 1 the policy is not enforced · 2 the control did not fire.
 */
import { ASTEngine } from "../../../../src/ast/engine"
import { RealDartAnalyzer } from "../../../../src/ast/real-dart-analyzer"

const syntheticPath = "fixtures/dart/error-region-emission.dart"

/** A file the compiler rejects: `o case Point(…)` is only legal inside `if`/`switch`. */
const DAMAGED = `
class Point {
  final int x;
  const Point(this.x);
}

bool test(Object o) => o case Point(x: 1);

int valid(String s) {
  return s.length;
}
`

/** The same constructs in a well-formed file — the positive control. */
const VALID = `
class Point {
  final int x;
  const Point(this.x);
}

bool test(Object o) {
  if (o case Point(x: 1)) return true;
  return false;
}

int valid(String s) {
  return s.length;
}
`

type Row = { type: string; source: string; target: string; line?: number }

async function analyze(src: string): Promise<{ rows: Row[]; errors: number }> {
  const parser = await (ASTEngine as any).getParser("dart")
  const tree = parser.parse(src)
  const result: any = new RealDartAnalyzer().analyze(tree.rootNode, src, syntheticPath)
  return {
    rows: (result?.relationships ?? []).map((r: any) => ({ type: r.type, source: r.source, target: r.target, line: r.line_number })),
    errors: (result?.errors ?? []).length,
  }
}

const failures: string[] = []

// ---- CONTROL: the well-formed file MUST produce the rows the damaged one loses.
const valid = await analyze(VALID)
if (valid.errors !== 0) failures.push(`control: the well-formed source reported ${valid.errors} parse error(s) — the control is broken`)
if (!valid.rows.some((r) => r.type === "uses" && r.target === "String.length")) {
  failures.push("control: the well-formed source did not produce its String.length read — the control cannot fire")
}

// ---- THE DAMAGED FILE.
const damaged = await analyze(DAMAGED)
if (damaged.errors === 0) failures.push("damaged: the source was expected to carry parse errors and reported none — the probe is no longer testing damage")
// Every row that came from the DAMAGED function is the recovery's invention.
for (const r of damaged.rows.filter((x) => x.source === "test")) {
  failures.push(`damaged: a relationship was published from the damaged function — ${r.type} ${r.source} -> ${r.target} @ line ${r.line}`)
}
// The fabricated construction the old behavior produced is named explicitly: a
// recovery fragment is not a construction.
const phantom = damaged.rows.find((r) => r.type === "instantiates" && r.target === "Point")
if (phantom) failures.push(`damaged: the recovery fragment published ${phantom.type} -> ${phantom.target} @ line ${phantom.line}`)
// ...and the SURVIVING function must still be read: suppressing the damaged body
// must not become "suppress the file".
if (!damaged.rows.some((r) => r.type === "uses" && r.target === "String.length")) {
  failures.push("damaged: the intact function's String.length read was lost — the fix must scope the damage to the damaged BODY")
}

for (const f of failures) console.error(`FAIL ${f}`)
if (failures.length === 0) {
  console.log(`PASS error-region emission — ${damaged.rows.length} row(s) in the damaged file, none from the damaged body; the intact function keeps its read; the control fires`)
  process.exit(0)
}
process.exit(1)
