// THE REFUTER, extracted VERBATIM from script/m14/incoming-gate.ts:3589-3628 (the only edit is the
// `export` keyword, so tsx can import it — diffed against the gate's own lines in the run that
// produced refute-check.out, and identical). A re-implementation would be a second opinion; the gate
// is the authority, so the gate's own source is what runs here.
import { kindHasGrammarCandidate, grammarVocabulary } from "../../validation/m14/measurements/ruby-kind-2026-12-04/refuter-extract.ts"

const { getParser } = await import("<corpus-root>/mcp/backbencher-brain/src/ast/engine.ts")
const parser: any = await getParser("ruby" as any)
const L: any = parser?.language ?? parser?.getLanguage?.()
const names: string[] = []
for (let i = 0; i < (L.nodeTypeCount ?? 0); i++) { const t = L.nodeTypeForId?.(i); if (t) names.push(String(t)) }
const vocab = grammarVocabulary(names)!
console.log(`vocabulary: ${L.nodeTypeCount} ids -> ${vocab.size} distinct lowercase names`)

const ZERO = ["implements", "decorates", "renders", "part_of"]
console.log("\n-- the four zero kinds, through the GATE's own function --")
for (const k of ZERO) {
  const v = kindHasGrammarCandidate(k, vocab)
  console.log(`  ${k.padEnd(12)} hasCandidate=${String(v).padEnd(5)}  ${v === true ? "=> notExpressible is REFUTED" : v === false ? "=> notExpressible is UNREFUTED" : "=> refuter DID NOT RUN"}`)
}

console.log("\n-- controls on the CHECK ITSELF --")
console.log(`  contains    = ${String(kindHasGrammarCandidate("contains", vocab)).padEnd(5)} POSITIVE control: must be true (grammar carries block/body nodes)`)
console.log(`  no_such_xyz = ${String(kindHasGrammarCandidate("no_such_xyz", undefined)).padEnd(5)} must be undefined: an UNREAD vocabulary is 'not asked', never 'no candidate'`)
console.log(`  undefined   = ${String(kindHasGrammarCandidate("implements", undefined)).padEnd(5)} must be undefined`)

console.log("\n-- PLANTED CONTROLS: each adds the node that WOULD carry the kind. Every one must flip to true,")
console.log("   because a check that cannot fail is not evidence, and these four falses are only evidence")
console.log("   if the same function says true when the node is there --")
for (const [kind, node] of [["implements","interface_declaration"],["decorates","annotation_node"],["renders","jsx_element"],["part_of","namespace_declaration"]] as const) {
  const forged = grammarVocabulary([...names, node])!
  console.log(`  PLANTED '${node}'-> ${kind.padEnd(12)} = ${String(kindHasGrammarCandidate(kind, forged)).padEnd(5)} must be true`)
}
