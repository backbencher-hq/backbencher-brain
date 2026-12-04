// CLAUSE 6, TESTED BY EXECUTION ON THE LANE'S OWN DECLARATION — not by reading the file.
//
// WHY A HARNESS RATHER THAN READING THE DECLARATION. The eighth check in this programme that could
// not fail was one that read a field and agreed with itself. A declaration can LOOK complete and be
// refused by the gate for a reason no reader can see: a kind stated under a key the gate cannot
// resolve, a count that disagrees with the measured population (R114), a zero with no
// `expressibility` (R98), or an inexpressibility claim the grammar refutes (R109).
//
// SO THIS RUNS THE GATE'S OWN FUNCTIONS. They are EXTRACTED FROM THE GATE'S SOURCE AT RUN TIME by
// slicing its text — so the harness cannot drift from the rule it tests. If the extraction fails,
// the harness REFUSES rather than passing vacuously.
//
// THE INPUTS ARE HONEST, and each is named:
//   · rulings      the lane's own `causeRulings` from the committed declaration
//   · vocabulary   the javascript grammar's REAL node-type list, from getParser (R109's producer)
//   · measured     TABLE 1's per-kind edge counts from a COMMITTED whole-population log (R114)
//   · population   the fingerprint those counts were measured over
//
// THE NEGATIVE CONTROL. `--plant` deletes a kind and re-runs; the harness must then report that kind
// as UNRULED. A harness that passes on a declaration with a kind removed cannot fail.
//
// USAGE: bun .jsaudit/clause6-harness.mjs [--log=.jsaudit/head-run1.out] [--decl=<path>] [--plant]
import { readFileSync } from "node:fs"

const arg = (k, d) => process.argv.slice(2).find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=") ?? d
const LOG = arg("log", ".jsaudit/head-run1.out")
const DECL = arg("decl", "validation/m14/instruments/javascript/incoming-declaration.json")
const PLANT = process.argv.includes("--plant")

const gateSrc = readFileSync("script/m14/incoming-gate.ts", "utf8")

/** slice a top-level `const NAME` / `export function NAME` block out of the gate's own source. */
function sliceConst(name) {
  const at = gateSrc.indexOf(`export const ${name}`)
  const i = at >= 0 ? at : gateSrc.indexOf(`const ${name}`)
  if (i < 0) throw new Error(`REFUSED — "${name}" not found in incoming-gate.ts; a harness that cannot find its rule proves nothing`)
  const open = gateSrc.indexOf("[", i)
  const close = gateSrc.indexOf("]", open)
  if (open < 0 || close < 0) throw new Error(`REFUSED — could not bound the array literal for "${name}"`)
  return gateSrc.slice(open, close + 1)
}
function sliceFunction(name) {
  const i = gateSrc.indexOf(`export function ${name}(`)
  if (i < 0) throw new Error(`REFUSED — "export function ${name}(" not found in incoming-gate.ts`)
  // THE BODY BEGINS AT THE FIRST `{` AFTER THE PARAMETER LIST AND ITS RETURN TYPE CLOSES. A return
  // annotation like `): { ok: boolean; … }` holds braces of its own, so the naive "first `{` after
  // the name" landed INSIDE the annotation and the sliced body was empty — the extraction reported
  // a function name with no body, and the harness then failed at CALL time with "not a function".
  // ⇒ MATCH THE PAREN FIRST, then the annotation's closing, then the body's opening brace.
  let p = gateSrc.indexOf("(", i)
  let pd = 0, afterParams = -1
  for (let k = p; k < gateSrc.length; k++) {
    if (gateSrc[k] === "(") pd++
    else if (gateSrc[k] === ")") { pd--; if (pd === 0) { afterParams = k + 1; break } }
  }
  if (afterParams < 0) throw new Error(`REFUSED — unbalanced parameter list slicing "${name}"`)
  // A RETURN ANNOTATION COMES BEFORE THE BODY AND HOLDS BRACES OF ITS OWN
  // (`): { ok: boolean; failures: string[] } {`). Taking the first `{` after the parameter list
  // therefore landed on the ANNOTATION, and the brace match closed on the annotation's own `}`,
  // yielding a slice with a signature and NO BODY. So: if the signature continues with `:`, the
  // annotation's type literal is brace-matched and SKIPPED first, and the body brace is the next one.
  let scan = afterParams
  while (scan < gateSrc.length && /\s/.test(gateSrc[scan])) scan++
  let j
  if (gateSrc[scan] === ":") {
    const typeOpen = gateSrc.indexOf("{", scan)
    if (typeOpen < 0) throw new Error(`REFUSED — return annotation with no type literal for "${name}"`)
    let td = 0, typeClose = -1
    for (let k = typeOpen; k < gateSrc.length; k++) {
      if (gateSrc[k] === "{") td++
      else if (gateSrc[k] === "}") { td--; if (td === 0) { typeClose = k; break } }
    }
    if (typeClose < 0) throw new Error(`REFUSED — unbalanced return annotation for "${name}"`)
    j = gateSrc.indexOf("{", typeClose + 1)
  } else {
    j = gateSrc.indexOf("{", scan)
  }
  if (j < 0) throw new Error(`REFUSED — no body brace after the signature of "${name}"`)
  // THE SLICE MUST CONTAIN THE BODY, NOT JUST THE SIGNATURE. An extracted function with no body
  // exports as `undefined` and the harness would fail at CALL time with a message that says nothing
  // about the extraction — which is how a broken harness looks like a broken declaration.
  const guard = gateSrc.indexOf("}", j)
  if (guard < 0) throw new Error(`REFUSED — sliced "${name}" has no closing brace`)
  let depth = 0
  for (let k = j; k < gateSrc.length; k++) {
    if (gateSrc[k] === "{") depth++
    else if (gateSrc[k] === "}") { depth--; if (depth === 0) return gateSrc.slice(i, k + 1) }
  }
  throw new Error(`REFUSED — unbalanced braces slicing "${name}"`)
}
function sliceType(name) {
  const i = gateSrc.indexOf(`export type ${name} =`)
  if (i < 0) throw new Error(`REFUSED — "export type ${name}" not found`)
  const end = gateSrc.indexOf("\n}", i)
  return gateSrc.slice(i, end + 2)
}

// THE PIECES, each extracted and then COUNTED so a silent empty slice is impossible.
// THE KIND LIST IS DERIVED, NOT LITERAL — `SYNTACTIC_RELATIONSHIP_KINDS` is built from the real
// `RelationshipType` enum minus the DERIVED set, so slicing its text yields no names. The harness
// therefore computes it the SAME WAY the gate does, from the shipped enum, and refuses if it is
// not 14. A hardcoded list here would be a second copy of the vocabulary that could drift.
const GT = await import("../src/ast/graph.ts")
const KINDS_ALL = Object.values(GT.GraphIntelligence?.RelationshipType ?? GT.RelationshipType ?? {})
const DERIVED = GT.GraphIntelligence.DERIVED_RELATIONSHIP_TYPES
const KINDS_DERIVED = [...new Set(KINDS_ALL.filter((v) => !DERIVED.has(v)))]
if (KINDS_DERIVED.length !== 14) throw new Error(`REFUSED — the derived kind list holds ${KINDS_DERIVED.length} kinds, not 14`)

const pieces = {
  KINDS: "export const SYNTACTIC_RELATIONSHIP_KINDS: ReadonlyArray<string> = " + JSON.stringify(KINDS_DERIVED),
  CANDIDATES: (() => {
    const i = gateSrc.indexOf("const KIND_CANDIDATES")
    const end = gateSrc.indexOf("/** One lane's grammar vocabulary")
    if (i < 0 || end < 0) throw new Error("REFUSED — KIND_CANDIDATES block not found")
    return gateSrc.slice(i, end)
  })(),
  CauseRuling: sliceType("CauseRuling"),
  rulingCount: sliceFunction("rulingCount"),
  kindHas: sliceFunction("kindHasGrammarCandidate"),
  clause6: sliceFunction("clause6Check"),
}
const KIND_COUNT = (pieces.KINDS.match(/"/g) ?? []).length / 2
if (KIND_COUNT !== 14) throw new Error(`REFUSED — the extracted kind list holds ${KIND_COUNT} kinds, not 14`)

const mod = [
  "// GENERATED AT RUN TIME by clause6-harness.mjs from script/m14/incoming-gate.ts — do not edit.",
  "type CauseRuling = " + pieces.CauseRuling.replace(/^export type CauseRuling = /, ""),
  pieces.KINDS.replace(/^export const/, "export const"),
  "export const KIND_CANDIDATES: Record<string, ReadonlyArray<string>> = " +
    pieces.CANDIDATES.slice(pieces.CANDIDATES.indexOf("{"), pieces.CANDIDATES.lastIndexOf("}") + 1),
  pieces.rulingCount.replace(/^export function/, "export function"),
  pieces.kindHas.replace(/^export function/, "export function"),
  pieces.clause6.replace(/^export function/, "export function"),
].join("\n\n")
const { writeFileSync } = await import("node:fs")
writeFileSync(".jsaudit/.clause6-extracted.ts", mod)
const G = await import("./.clause6-extracted.ts")

// ── THE GRAMMAR VOCABULARY: the REAL node list, from the parser the analyzer uses.
const { getParser } = await import("../src/ast/engine.ts")
const parser = await getParser("javascript")
const lang = parser.getLanguage ? parser.getLanguage() : parser.language
const nodeNames = []
for (let i = 0; i < lang.nodeTypeCount; i++) nodeNames.push(lang.nodeTypeForId(i))
const vocab = G.grammarVocabulary ? G.grammarVocabulary(nodeNames) : new Set(nodeNames.map((t) => t.toLowerCase()))
if (!vocab || vocab.size === 0) throw new Error("REFUSED — the grammar vocabulary is EMPTY; the refuter would not run, and an unanswered question is not a negative one")

// ── THE MEASURED COUNTS: TABLE 1's own rows from a committed log.
const logRaw = readFileSync(LOG, "utf8")
const measured = new Map()
for (const line of logRaw.split("\n")) {
  const m = line.match(/^([a-z_]+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/)
  if (m && m[1] !== "type") measured.set(m[1], Number(m[2]))
}
if (measured.size !== 14) throw new Error(`REFUSED — TABLE 1 in ${LOG} yielded ${measured.size} per-kind rows, not 14`)

// ── THE DECLARATION.
const decl = JSON.parse(readFileSync(DECL, "utf8"))
const rulings = JSON.parse(JSON.stringify(decl.causeRulings ?? {}))
const popLine = logRaw.split("\n").find((l) => l.trim().startsWith("population:"))
const fp = String(decl.meta?.population ?? popLine ?? "").trim()

// THE PLANT: remove one kind's ruling. The harness must then find it UNRULED.
const PLANTED_KIND = "contains"
if (PLANT) {
  if (rulings.__byKind) delete rulings.__byKind[PLANTED_KIND]
  delete rulings[PLANTED_KIND]
  if (rulings.__byKind) rulings.__byKind[PLANTED_KIND] = undefined
}

const res = G.clause6Check("javascript", rulings, vocab, DECL, measured, fp)

const zero = [...measured.entries()].filter(([, n]) => n === 0).map(([k]) => k)
console.log(`declaration : ${DECL}`)
console.log(`measured log: ${LOG}`)
console.log(`vocabulary  : ${vocab.size} node types (REAL, from getParser("javascript"))`)
console.log(`kinds stated: ${Object.keys(rulings.__byKind ?? {}).length} under __byKind of 14`)
console.log(`measured ZERO kinds: ${zero.join(",") || "(none)"}`)
console.log(`\nCLAUSE 6 ${res.ok ? "PASS" : "FAIL"} — ${res.detail}`)
if (res.failures.length) for (const f of res.failures) console.log("  · " + f)

if (PLANT) {
  // THE NEGATIVE CONTROL: with a kind removed the check MUST refuse, and it must name that kind.
  const caught = !res.ok && res.failures.some((f) => f.includes(PLANTED_KIND))
  console.log(`\nNEGATIVE CONTROL (kind "${PLANTED_KIND}" removed): ${caught ? "FIRED — the harness can fail" : "DID NOT FIRE — this harness cannot detect a missing kind, so its PASS is worthless"}`)
  process.exit(caught ? 0 : 1)
}
process.exit(res.ok ? 0 : 1)
