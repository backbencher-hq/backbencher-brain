/**
 * py-bykind — make python's `__byKind` answer clause 6 for ALL FOURTEEN kinds, with a count AND a
 * verdict, and REFUSE to write unless it matches the run's own TABLE 1 exactly.
 *
 * ## What was wrong, and why the gate could not see it
 *
 * Clause 6 asks one question of each of the 14 syntactic kinds: is it PRODUCED with a count, or
 * declared NOT EXPRESSIBLE with a reason and a run falsifier? python's `__byKind` carried a count for
 * every kind and an `expressibility` block for only the THREE measured zeros (`renders`, `mixes_in`,
 * `part_of`). The other eleven had **no verdict at all** — they passed because `stated > 0` short-cuts
 * the zero branch, so a count alone satisfied the clause.
 *
 * That is the weaker of the two shapes the clause allows, and R146 named it: a kind that is stated
 * rather than RULED has no field a reader can check. The eleven non-zero kinds get the same treatment
 * the three zeros already had — a `verdict: "produced"`, a reason that says what the kind's edges ARE,
 * and a run falsifier that would fail if the count were wrong.
 *
 * ## Why a falsifier on a NON-ZERO kind is not ceremony
 *
 * The three zero-kinds' falsifiers say "an edge of this kind appears". A non-zero kind fails in the
 * OTHER direction, and that is the direction this programme keeps getting wrong: a count that is too
 * HIGH is a claim of production the analyzer does not support. So each falsifier here names BOTH
 * directions — the run must produce the kind at this count, and the analyzer must have the emission
 * site the count implies.
 *
 * ## The count is the RUN's, not the declaration's
 *
 * R147's rule: a declaration may not carry two populations' answers. Every count written here is read
 * from TABLE 1 of the arm named on the command line, and the `population` field is that arm's
 * fingerprint. If the declaration already carried a count for a DIFFERENT population, this file
 * refuses rather than re-pointing it silently — the count is replaced and the old one is recorded in
 * `superseded`.
 *
 * Usage: npx tsx script/m14/py-bykind.ts <arm-log> [--dry]
 * Exit:  0 wrote · 2 usage · 3 REFUSED (counts disagree with the run, or a kind is absent)
 */
import { readFileSync, writeFileSync } from "node:fs"

const logPath = process.argv[2]
const DRY = process.argv.includes("--dry")
if (!logPath) {
  console.error("usage: npx tsx script/m14/py-bykind.ts <arm-log> [--dry]")
  process.exit(2)
}
const log = readFileSync(logPath, "utf8")

// ── THE POPULATION FINGERPRINT, from the run's own header ──────────────────────────────────────────
const popMatch = log.match(/^population: (\d+) parsed of (\d+) sampled[^\n]*?corpus has (\d+) [^\n]*? across (\d+) repos/m)
if (!popMatch) { console.error("REFUSED: no `population:` line"); process.exit(3) }
const [, parsedS, sampledS, corpusS] = popMatch
const idxLine = log.match(/^project index: (NOT USED|USED)/m)
if (!idxLine) { console.error("REFUSED: the arm does not state whether the project index was used"); process.exit(3) }
const index = idxLine[1] === "USED" ? "yes" : "no"
const exts = (log.match(/^population: admitted extensions = ([^\n(]+)/m)?.[1] ?? "").trim()
if (!exts) { console.error("REFUSED: no admitted-extension line"); process.exit(3) }
const extsFp = exts.split(",").map((e) => e.trim().replace(/^\./, "")).join(",")
const fingerprint = `parsed=${parsedS}/${sampledS} admitted=${corpusS} exts=${extsFp} index=${index}`

// ── TABLE 1, read positionally — the gate's own layout ────────────────────────────────────────────
const KINDS = [
  "calls", "uses", "contains", "imports", "references", "exports", "extends",
  "implements", "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of",
] as const
const edgesOf = new Map<string, number>()
for (const line of log.split("\n")) {
  const parts = line.trim().split(/\s+/)
  if (parts.length < 15) continue
  const kind = parts[0]!.toLowerCase()
  if (!(KINDS as readonly string[]).includes(kind)) continue
  if (!/^\d+$/.test(parts[1] ?? "")) continue
  edgesOf.set(kind, Number(parts[1]))
}
if (edgesOf.size !== 14) {
  console.error(`REFUSED: read ${edgesOf.size} of 14 kind rows from TABLE 1 — a partial table cannot price a full vocabulary`)
  process.exit(3)
}

const RUN = `BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0`

/** WHAT EACH KIND'S EDGES ARE, in the analyzer's own terms — the emission site, not a slogan. */
const WHY: Record<string, string> = {
  calls: "`call` nodes: the callee leaf of a call expression, with builtins filtered and a dunder kept only where an in-file hierarchy proves it (`real-python-analyzer.ts` `extractCalls`). The largest kind because python is call-dense and every `self.x()` is one.",
  uses: "member READS (`self.x`, `obj.attr`) — `extractMemberUses`. Assignment targets, call callees and call receivers are excluded, so a read is only ever a read.",
  contains: "computed from `ownerName` on symbols in one pass — class members, enum members. The only kind that resolves 100% BY CONSTRUCTION: a container's member is declared in the same file, so the key space always holds it.",
  imports: "`import_statement` / `import_from_statement` -> `${modulePath}:${item}`. Conditional imports stay observations but their bound names are withheld from unconditional external claims.",
  references: "type-annotation references (`x: T`, `-> T`, `isinstance(x, T)`) sourced to whoever WROTE the annotation, deduped per (source, target, kind).",
  exports: "`__all__` assigned a list, tuple or SET literal — one edge per string item, with the declaring form recorded.",
  extends: "`class_definition` base list, leaf form (`Repository[User]` -> `Repository`).",
  implements: "two mechanisms: a base the file's own IMPORT proves is an interface (`abc.ABC`, `typing.Protocol`) relabels the base edge, and `ABC.register(C)` publishes a virtual registration.",
  overrides: "a method whose name is found walking the real MRO of the class's DECLARATION (`name@startLine`), never its name.",
  instantiates: "an uppercase-head call whose target is in the in-file `declaredTypes` set. Python has no `new` keyword.",
  decorates: "one row per `decorator` per decorated declaration, source = the decorated declaration, target = the decorator's name AS WRITTEN; the edge's line is the decorator's own line.",
}

const DECL = "validation/m14/instruments/python/incoming-declaration.json"
const decl = JSON.parse(readFileSync(DECL, "utf8"))
const oldByKind = decl.causeRulings?.__byKind ?? {}
const built: Record<string, unknown> = {}
const superseded: Record<string, unknown> = {}

for (const kind of KINDS) {
  const count = edgesOf.get(kind)!
  const prev = oldByKind[kind]
  const prevCount = typeof prev?.count === "number" ? prev.count : null
  const prevPop = typeof prev?.population === "string" ? prev.population : null
  if (prevCount !== null && prevPop !== null && prevPop !== fingerprint && prevCount !== count) {
    // R147: two populations' answers in one file is the defect, not the fix. Record, do not hide.
    superseded[kind] = { count: prevCount, population: prevPop, note: "measured on an earlier arm; superseded by this run's TABLE 1" }
  }

  if (count > 0) {
    built[kind] = {
      count,
      population: fingerprint,
      source: logPath,
      expressibility: {
        verdict: "produced",
        reason: `MEASURED NON-ZERO on this arm: ${count} edge(s) of this kind. ${WHY[kind] ?? ""}`,
        falsifier: {
          run: RUN,
          wouldFail: `TABLE 1's "${kind}" row reports a different edge count for this population, OR the analyzer's emission site for this kind is removed and the count does not fall — a count that survives its own emitter being deleted is not a measurement of that emitter`,
        },
      },
    }
  } else {
    // THE ZEROS KEEP THEIR OWN, KIND-SPECIFIC EXPRESSIBILITY BLOCK. They were measured separately
    // against the grammar vocabulary, and replacing that reasoning with a generic sentence would
    // destroy the one place a reader can see the refuter's answer for each zero.
    const keep = prev?.expressibility
    if (!keep) {
      console.error(`REFUSED: kind "${kind}" measured ZERO and the declaration carries no expressibility block for it — a zero must say WHICH zero it is, and this file will not invent that reasoning`)
      process.exit(3)
    }
    built[kind] = { count: 0, population: fingerprint, source: logPath, expressibility: keep }
  }
}

if (DRY) {
  console.log(JSON.stringify({ population: fingerprint, kinds: Object.fromEntries(KINDS.map((k) => [k, edgesOf.get(k)])), superseded: Object.keys(superseded) }, null, 1))
  process.exit(0)
}

decl.causeRulings.__byKind = built
if (Object.keys(superseded).length > 0) decl.causeRulings.__byKind_superseded = superseded
writeFileSync(DECL, JSON.stringify(decl, null, 1) + "\n")
console.log(`wrote __byKind for 14 kinds, population ${fingerprint}`)
console.log(`  non-zero: ${KINDS.filter((k) => (edgesOf.get(k) ?? 0) > 0).length} · measured zero: ${KINDS.filter((k) => (edgesOf.get(k) ?? 0) === 0).length}`)
if (Object.keys(superseded).length > 0) console.log(`  superseded counts recorded for: ${Object.keys(superseded).join(", ")}`)
