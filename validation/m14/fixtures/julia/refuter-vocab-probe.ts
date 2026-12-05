/**
 * julia refuter-vocabulary probe — MEASURE the exact vocabulary the clause-6 refuter will see.
 *
 * WHY. `clause6Check` refutes a `notExpressible` claim by asking whether the language's OWN grammar
 * carries a node whose name contains one of `KIND_CANDIDATES[kind]`. That test is a SUBSTRING test
 * over a lowercased node-name list, so a claim is refuted by the GRAMMAR and not by prose. A lane
 * that writes `notExpressible` without measuring this list is guessing at the refuter's answer.
 *
 * IT IMPORTS THE GATE'S OWN FUNCTIONS rather than re-implementing them, so the probe cannot drift
 * from the arbiter: `kindHasGrammarCandidate` and `grammarVocabulary` are the arbiter's.
 *
 * IT CAN FAIL. The probe plants three CONTROLS before it trusts any julia result:
 *   1. a synthetic vocabulary that MUST refute `renders`  -> proves the "refuted" path is live
 *   2. a synthetic vocabulary that MUST NOT refute        -> proves the path is not always-on
 *   3. an empty/undefined vocabulary                     -> proves UNCHECKED is reported as UNCHECKED
 * If any control does not behave as stated the probe exits 3 and prints no julia table at all, so a
 * broken probe can never be read as "julia is unrefuted".
 *
 * IT CANNOT PROVE. A node list is evidence of PRESENCE, never of ABSENCE. The probe's output is the
 * word UNREFUTED, never "proven" — the same floor the gate prints.
 *
 * Usage: npx tsx validation/m14/fixtures/julia/refuter-vocab-probe.ts
 */
import { getParser } from "../../../../src/ast/engine"
import { grammarVocabulary, kindHasGrammarCandidate } from "../../../../script/m14/incoming-gate"

const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains",
               "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"] as const

// ── CONTROLS ────────────────────────────────────────────────────────────────────────────────
// A check that cannot fail is not evidence: these three assert the refuter's two branches and its
// unchecked state are all reachable BEFORE julia is looked at.
const ctlFail: string[] = []
{
  const mustRefute = grammarVocabulary(["element", "jsx_element"])   // renders candidate "element"
  if (kindHasGrammarCandidate("renders", mustRefute) !== true) ctlFail.push("control 1: a vocabulary carrying 'element' did NOT refute renders")
  const mustNot = grammarVocabulary(["call_expression", "identifier"])
  if (kindHasGrammarCandidate("renders", mustNot) !== false) ctlFail.push("control 2: a vocabulary with no render candidate DID refute renders")
  if (kindHasGrammarCandidate("renders", undefined) !== undefined) ctlFail.push("control 3: an unread vocabulary did not report UNCHECKED (undefined)")
  const mustRefuteMixin = grammarVocabulary(["include_expression"])
  if (kindHasGrammarCandidate("mixes_in", mustRefuteMixin) !== true) ctlFail.push("control 4: a vocabulary carrying 'include' did NOT refute mixes_in")
  // control 5: the substring test is the stated rule, not a word boundary — 'abstract_inheritance'
  // contains 'inherit' and MUST refute `extends` even though it is spelled as a compound.
  const mustRefuteExtends = grammarVocabulary(["abstract_inheritance"])
  if (kindHasGrammarCandidate("extends", mustRefuteExtends) !== true) ctlFail.push("control 5: a compound name containing 'inherit' did NOT refute extends")
}
if (ctlFail.length > 0) {
  console.error("PROBE REFUSED — the refuter's own branches did not behave, so no julia number below is evidence:")
  for (const f of ctlFail) console.error("  " + f)
  process.exit(3)
}
console.error("controls: 5/5 fired (refute path live, non-refute path live, UNCHECKED path live, substring rule pinned)")
// ────────────────────────────────────────────────────────────────────────────────────────────

const parser: any = await getParser("julia" as any)
const L: any = parser?.language ?? parser?.getLanguage?.()
const count = Number(L?.nodeTypeCount ?? 0)
const names: string[] = []
for (let i = 0; i < count; i++) {
  const t = L?.nodeTypeForId?.(i)
  if (t) names.push(String(t).toLowerCase())
}
const vocab = grammarVocabulary(names)
if (!vocab) { console.error("REFUSED: the wired julia grammar exposed 0 node types — UNCHECKED, not unrefuted"); process.exit(4) }

// The vocabulary may be enumerated MORE THAN ONCE under different ids (the grammar declares 245 ids
// / 224 unique names). Report both so the unique count is not silently substituted for the id count.
const unique = new Set(names)

console.log(`julia grammar vocabulary: ${count} ids, ${unique.size} unique names`)
console.log("")
console.log("kind          candidate(s) reached                              refuter verdict")
console.log("-".repeat(96))
const results: Record<string, { verdict: "REFUTED" | "UNREFUTED"; hits: string[] }> = {}
const CAND: Record<string, string[]> = {
  calls: ["call", "invocation"], imports: ["import", "include", "require"],
  extends: ["extends", "superclass", "heritage", "inheritance", "inherit"],
  implements: ["implements", "interface", "implementation"],
  uses: ["use", "reference", "type_identifier"], references: ["identifier", "reference", "variable"],
  contains: ["block", "body", "declaration", "class_body"],
  instantiates: ["new", "instantiation", "object_creation", "construct"],
  overrides: ["override", "modifier"], exports: ["export", "package"],
  decorates: ["decorator", "annotation", "attribute", "directive"],
  renders: ["element", "tag", "markup", "component", "template", "jsx"],
  mixes_in: ["mixin", "trait", "include"], part_of: ["module", "namespace", "package", "file"],
}
for (const k of KINDS) {
  const has = kindHasGrammarCandidate(k, vocab)
  const hits = [...unique].filter((v) => CAND[k].some((c) => v.includes(c))).sort()
  results[k] = { verdict: has === true ? "REFUTED" : "UNREFUTED", hits }
  const shown = hits.length === 0 ? "-- none --" : hits.slice(0, 6).join(", ") + (hits.length > 6 ? ` (+${hits.length - 6})` : "")
  console.log(`${k.padEnd(13)} ${shown.padEnd(52)} ${has === true ? "REFUTED (expressible)" : "UNREFUTED"}`)
}
console.log("")
console.log("A REFUTED row means a verdict of notExpressible for that kind would be REJECTED by clause 6.")
console.log("UNREFUTED is not 'not expressible' — absence of a candidate node is not evidence of absence.")
console.log(JSON.stringify({ vocabularyIds: count, vocabularyUnique: unique.size, results }, null, 2))
