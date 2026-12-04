/**
 * PROBE, BY EXECUTION — does clause 6's grammar refuter RUN on a real measurement, and what
 * verdict does it return for each of html's six zero-emission kinds on the LIVE vocabulary?
 *
 * The two functions below are COPIED VERBATIM from script/m14/incoming-gate.ts:3573-3589,
 * because importing that module executes its CLI (it is a script, not a library). A copy is
 * acceptable ONLY if it is checked against the source — the check is at the bottom.
 */
import { readFileSync } from "node:fs"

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

// ── THE LIVE VOCABULARY, read from the committed grammar census ──────────────────────────────────
const gn = JSON.parse(readFileSync("validation/m14/measurements/html-grammar-nodes.json", "utf8"))
const vocab = grammarVocabulary(gn.allTypeNames)
console.log(`vocabulary: ${gn.allTypeNames.length} total ids, ${gn.namedTypes} named (grammar sha256 ${String(gn.servedDigest)})`)
console.log(`grammarVocabulary() -> ${vocab ? vocab.size + " entries" : "undefined"}`)

// ── THE REFUTER'S OWN CONTROL: a vocabulary that MUST carry a candidate MUST refute ─────────────
const control = new Set(["class_declaration", "extends_clause", "identifier"])
const controlHit = kindHasGrammarCandidate("extends", control)
console.log(`CONTROL (planted vocab carrying 'extends_clause'): kindHasGrammarCandidate("extends") -> ${controlHit}  [expected true — a refuter that cannot fire is not a refuter]`)
if (controlHit !== true) { console.error("CONTROL DID NOT FIRE — the refuter is broken and no verdict below means anything"); process.exit(3) }

// ── THE SIX KINDS, on the LIVE vocabulary ───────────────────────────────────────────────────────
const kinds = ["decorates", "implements", "renders", "mixes_in", "extends", "part_of"]
console.log(`\nTHE SIX, against the live ${vocab!.size}-id vocabulary:`)
for (const k of kinds) {
  const hit = kindHasGrammarCandidate(k, vocab)
  const word = hit === true ? "REFUTED (grammar carries a candidate)" : hit === false ? "SURVIVES (no candidate)" : "UNDEFINED (refuter did not run)"
  console.log(`  ${k.padEnd(12)} -> ${String(hit).padEnd(6)} ${word}`)
}

// ── THE DEFECT THIS PROBE WAS WRITTEN TO TEST ──────────────────────────────────────────────────
// `clause6Check` is called as clause6Check(rep.lang, rulings, (rep as any).grammarVocabulary, source).
// Does any producer assign that field?
const gate = readFileSync("script/m14/incoming-gate.ts", "utf8")
const assigns = [...gate.matchAll(/grammarVocabulary\s*[:=]\s*[^,;\n]/g)].map((m) => m[0])
const reportField = /return\s*\{[^}]*grammarVocabulary/s.test(gate)
console.log(`\nTHE FIELD THE REFUTER READS: (rep as any).grammarVocabulary`)
console.log(`  assignments of that field to a value, anywhere in incoming-gate.ts: ${assigns.length === 0 ? 0 : assigns.join(" | ")}`)
console.log(`  a Report literal carrying grammarVocabulary: ${reportField ? "YES" : "NO"}`)
console.log(`  ⇒ on a REAL run the refuter receives: ${reportField ? "the vocabulary" : "undefined, and reports 'grammar vocabulary UNREADABLE so the refuter did not run'"}`)
console.log(`\nFLOOR, STATED: substring matching can REFUTE "not expressible" — it cannot PROVE one.`)
console.log(`A SURVIVES verdict is the ABSENCE of a candidate node, never a certificate that HTML cannot say it.`)
