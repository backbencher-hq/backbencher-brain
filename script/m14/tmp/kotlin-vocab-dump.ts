/**
 * kotlin-vocab-dump.ts — WRITE the refuter's own input as a COMMITTED artifact.
 *
 * The gate builds `grammarVocabulary` from `getParser(lang).language` over nodeTypeCount ids
 * (script/m14/incoming-gate.ts:2354-2371). This dumps those exact names so the declaration's rulings
 * cite a file a reader can check, instead of a number in prose. It refuses an empty enumeration,
 * because an empty vocabulary must never read as "no candidates".
 */
import { writeFileSync } from "node:fs"
import { getParser } from "../../../src/ast/engine.js"

const parser: any = await getParser("kotlin" as any)
const L: any = parser?.language ?? parser?.getLanguage?.()
if (typeof L?.nodeTypeCount !== "number" || L.nodeTypeCount <= 0) {
  console.error("REFUSED: getParser('kotlin').language exposes no nodeTypeCount")
  process.exit(2)
}
const names: string[] = []
for (let i = 0; i < L.nodeTypeCount; i++) {
  const t = L.nodeTypeForId?.(i)
  if (t) names.push(String(t).toLowerCase())
}
if (names.length === 0) { console.error("REFUSED: 0 node names enumerated"); process.exit(3) }

const out = {
  _about: "THE GRAMMAR REFUTER'S OWN INPUT for kotlin, read through the PRODUCTION parser the gate uses. clause 6 refuses a notExpressible claim when the language's vocabulary carries a candidate node for the kind (script/m14/incoming-gate.ts kindHasGrammarCandidate). Absence of a candidate is UNREFUTED, never proof.",
  producedBy: "script/m14/tmp/kotlin-vocab-dump.ts — getParser('kotlin').language, nodeTypeCount ids, exactly as incoming-gate.ts:2354-2371 builds it",
  language: "kotlin",
  nodeTypeCount: L.nodeTypeCount,
  enumerated: names.length,
  nodeTypes: names,
  candidateScan: Object.fromEntries(
    (["calls","imports","extends","implements","uses","references","contains","instantiates",
      "overrides","exports","decorates","renders","mixes_in","part_of"] as const).map((k) => {
      const C: Record<string, string[]> = {
        calls: ["call","invocation"], imports: ["import","include","require"],
        extends: ["extends","superclass","heritage","inheritance","inherit"],
        implements: ["implements","interface","implementation"],
        uses: ["use","reference","type_identifier"], references: ["identifier","reference","variable"],
        contains: ["block","body","declaration","class_body"],
        instantiates: ["new","instantiation","object_creation","construct"],
        overrides: ["override","modifier"], exports: ["export","package"],
        decorates: ["decorator","annotation","attribute","directive"],
        renders: ["element","tag","markup","component","template","jsx"],
        mixes_in: ["mixin","trait","include"], part_of: ["module","namespace","package","file"],
      }
      const hits = names.filter((n) => C[k].some((c) => n.includes(c)))
      return [k, { refutable: hits.length > 0, hits: hits.slice(0, 8), hitCount: hits.length }]
    }),
  ),
}
writeFileSync("validation/m14/measurements/kotlin-grammar-vocabulary.json", JSON.stringify(out, null, 2) + "\n")
console.log(`wrote validation/m14/measurements/kotlin-grammar-vocabulary.json — ${names.length} node types`)
const unref = Object.entries(out.candidateScan).filter(([, v]: any) => !v.refutable).map(([k]) => k)
console.log(`UNREFUTABLE (a notExpressible claim could survive): ${unref.join(", ") || "none"}`)
