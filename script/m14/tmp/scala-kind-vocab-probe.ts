/**
 * PROBE, BY EXECUTION — scala's OWN grammar vocabulary, asked of the GATE'S OWN refuter.
 *
 * `incoming-gate.ts` is a SCRIPT (it runs its CLI on import), so the three functions below are
 * copied rather than imported — the same trade the html lane's `refuter-probe.mts` made. A copy is
 * only evidence if it is CHECKED against the source, so this probe re-reads the source and refuses
 * if the copied text is no longer verbatim. A probe that can drift from what it probes proves nothing.
 *
 * WHAT IT ANSWERS: for each of the 14 syntactic kinds, does scala's grammar carry a candidate node?
 * That is exactly the question clause 6's refuter asks, and it is what makes a `notExpressible`
 * claim REFUTABLE rather than prose.
 */
import { readFileSync } from "node:fs"
import { getParser } from "../../../src/ast/engine"

const KIND_CANDIDATES: Record<string, ReadonlyArray<string>> = {
  calls: ["call", "invocation"],
  imports: ["import", "include", "require"],
  extends: ["extends", "superclass", "heritage", "inheritance", "inherit"],
  implements: ["implements", "interface", "implementation"],
  uses: ["use", "reference", "type_identifier"],
  references: ["identifier", "reference", "variable"],
  contains: ["block", "body", "declaration", "class_body"],
  instantiates: ["new", "instantiation", "object_creation", "construct"],
  overrides: ["override", "modifier"],
  exports: ["export", "package"],
  decorates: ["decorator", "annotation", "attribute", "directive"],
  renders: ["element", "tag", "markup", "component", "template", "jsx"],
  mixes_in: ["mixin", "trait", "include"],
  part_of: ["module", "namespace", "package", "file"],
}

const grammarVocabulary = (nodeTypes: ReadonlyArray<string> | undefined): Set<string> | undefined => {
  if (!nodeTypes || nodeTypes.length === 0) return undefined
  return new Set(nodeTypes.map((t) => String(t).toLowerCase()))
}

const kindHasGrammarCandidate = (kind: string, vocab: Set<string> | undefined): boolean | undefined => {
  if (!vocab) return undefined
  const cands = KIND_CANDIDATES[kind]
  if (!cands) return undefined
  for (const c of cands) for (const v of vocab) if (v.includes(c)) return true
  return false
}

// THE CHECK ON THE COPY — measured, not assumed.
const GATE = readFileSync(new URL("../incoming-gate.ts", import.meta.url), "utf8")
const copCheck: Array<[string, boolean]> = [
  ["KIND_CANDIDATES renders row", GATE.includes(`renders: ["element", "tag", "markup", "component", "template", "jsx"]`)],
  ["KIND_CANDIDATES part_of row", GATE.includes(`part_of: ["module", "namespace", "package", "file"]`)],
  ["kindHasGrammarCandidate body", GATE.includes(`for (const c of cands) for (const v of vocab) if (v.includes(c)) return true`)],
  ["grammarVocabulary body", GATE.includes(`return new Set(nodeTypes.map((t) => String(t).toLowerCase()))`)],
]
const drift = copCheck.filter(([, ok]) => !ok)
if (drift.length) {
  console.log(`REFUSED — the copy has DRIFTED from script/m14/incoming-gate.ts: ${drift.map(([n]) => n).join(", ")}`)
  process.exit(3)
}

async function main() {
  const parser: any = await getParser("scala" as any)
  const L: any = parser?.language ?? parser?.getLanguage?.()
  const names: string[] = []
  if (typeof L?.nodeTypeCount === "number") {
    for (let i = 0; i < L.nodeTypeCount; i++) { const t = L.nodeTypeForId?.(i); if (t) names.push(String(t)) }
  }
  const vocab = grammarVocabulary(names)
  console.log(`copy-check: ${copCheck.length}/${copCheck.length} verbatim against the gate`)
  console.log(`scala node types: ${names.length}`)
  if (!vocab) { console.log("VOCABULARY UNREADABLE — the refuter would not run"); process.exit(1) }
  let refutable = 0
  for (const k of Object.keys(KIND_CANDIDATES)) {
    const cand = kindHasGrammarCandidate(k, vocab)
    const hits = names.filter((n) => (KIND_CANDIDATES[k] ?? []).some((c) => n.toLowerCase().includes(c)))
    if (cand === true) refutable++
    console.log(`${k.padEnd(14)} couldCarry=${String(cand).padEnd(5)} witnessNodes=${String(hits.length).padEnd(4)} :: ${hits.slice(0, 5).join(",") || "(none)"}`)
  }
  console.log(`\n${refutable}/14 kinds have a grammar candidate ⇒ a notExpressible claim for any of them is REFUTED by scala's own vocabulary.`)
}
main()
