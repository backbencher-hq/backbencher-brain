/**
 * INDEX COMPLETENESS AND THE `isExternalBase` CLAIM.
 *
 * `isExternalBase` says "the PROJECT does not publish this base", and the arbiter
 * verifies it against the project's key space. Production builds the `.dart`
 * project index on every run — capped and incremental walks included — and stamps
 * `complete: false` unless the walk saw every file. The analyzer used to read that
 * index as if it were the whole project, so a base in the un-walked part would be
 * claimed external and then REFUTED by the arbiter: a claim the analyzer could
 * never have earned. Java's lane gates the same claim on `complete === true`; this
 * script pins the dart behavior in both directions.
 *
 * WHAT IS ASSERTED
 *   A  an INCOMPLETE index produces `baseBeyondRunScope` (the RUN bucket) — never
 *      `isExternalBase`;
 *   B  a COMPLETE index produces `isExternalBase` for the same source;
 *   C  no companion at all keeps the pre-existing `baseBeyondRunScope` behavior;
 *   D  the in-file refutation still works under an incomplete index: a base the
 *      file declares WITHOUT the member must not receive the edge at all.
 *
 * Run: `npx tsx validation/m14/fixtures/dart/index-completeness-claims.ts`
 * Exit: 0 pass · 1 a claim shape is wrong · 2 the control did not fire.
 */
import { ASTEngine } from "../../../../src/ast/engine"
import { RealDartAnalyzer } from "../../../../src/ast/real-dart-analyzer"

const SRC = `
class Sub extends External {
  @override
  void run() {}
}

class Known extends Object {
  @override
  String toString() => 'Known';
}
`

const MEMBERS = new Map<string, Set<string>>([["Base", new Set(["run"])]])
const BASES = new Map<string, string[]>()
// `External` is DELIBERATELY ABSENT: a base the index knows would take the
// inheritance-closed refutation (the index says it exposes no such member),
// which is a different rule from the external claim this script is about.
const KINDS = new Map<string, string>([["Base", "class"]])

function projectIndex(complete: boolean): any {
  return { typeMembers: MEMBERS, typeBases: BASES, typeKinds: KINDS, complete }
}

async function rows(context: any): Promise<any[]> {
  const parser = await (ASTEngine as any).getParser("dart")
  const tree = parser.parse(SRC)
  const result: any = new RealDartAnalyzer().analyze(tree.rootNode, SRC, "fixtures/dart/index-completeness-claims.dart", context)
  return (result?.relationships ?? []).filter((r: any) => r.type === "overrides")
}

const failures: string[] = []
const find = (rs: any[], target: string) => rs.find((r) => String(r.target) === target)

// A — incomplete index: the RUN bucket, not the project claim.
const incomplete = await rows({ projectIndex: projectIndex(false) })
const a = find(incomplete, "External.run")
if (!a) failures.push("A: no overrides row for External.run with an incomplete index")
else {
  if (a.metadata?.isExternalBase === true) failures.push("A: an INCOMPLETE index made the project claim `isExternalBase` — the arbiter can refute a base the walk never saw")
  if (typeof a.metadata?.baseBeyondRunScope !== "string") failures.push(`A: expected the run bucket baseBeyondRunScope, got ${JSON.stringify(a.metadata)}`)
}

// B — the same source with a COMPLETE index: the project claim is earned.
const complete = await rows({ projectIndex: projectIndex(true) })
const b = find(complete, "External.run")
if (!b) failures.push("B: no overrides row for External.run with a complete index")
else if (b.metadata?.isExternalBase !== true) failures.push(`B: a COMPLETE index did not produce isExternalBase, got ${JSON.stringify(b.metadata)}`)

// C — no companion: unchanged pre-existing behavior.
const bare = await rows(undefined)
const c = find(bare, "External.run")
if (!c) failures.push("C: no overrides row without a companion (control cannot fire)")
else if (typeof c.metadata?.baseBeyondRunScope !== "string") failures.push(`C: without a companion the RUN bucket was expected, got ${JSON.stringify(c.metadata)}`)

// D — the in-file refutation still holds under an incomplete index.
const declaredMembers = MEMBERS.get("External")
if (!declaredMembers) MEMBERS.set("External", new Set())
const refutationSrc = `
class ExtInFile { void other() {} }
class Child extends ExtInFile {
  @override
  void missing() {}
}
`
const parser = await (ASTEngine as any).getParser("dart")
const tree = parser.parse(refutationSrc)
const refResult: any = new RealDartAnalyzer().analyze(tree.rootNode, refutationSrc, "fixtures/dart/index-completeness-claims.dart", { projectIndex: projectIndex(false) })
const d = (refResult?.relationships ?? []).find((r: any) => r.type === "overrides" && String(r.source) === "Child.missing")
if (d) failures.push(`D: a base this file declares WITHOUT the member still received the edge (${d.target}) — an incomplete index must not weaken the in-file refutation`)

for (const f of failures) console.error(`FAIL ${f}`)
if (failures.length === 0) {
  console.log("PASS index completeness — incomplete index -> run bucket; complete index -> project claim; no companion unchanged; in-file refutation intact")
  process.exit(0)
}
process.exit(1)
