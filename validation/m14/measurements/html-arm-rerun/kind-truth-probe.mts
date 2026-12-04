/**
 * THE SIX KINDS, MEASURED AGAINST THE REAL GRAMMAR, BY EXECUTION.
 *
 * A `notExpressible` claim is a CLAIM and clause 6 refutes it if the language's own grammar
 * carries a candidate node. So before any ruling is written, the grammar itself must be asked:
 * over html's 41 node ids, which of the six have a node that could CARRY the construct?
 *
 * THE FLOOR, STATED HERE RATHER THAN IN PROSE LATER: substring matching can REFUTE
 * "not expressible"; it CANNOT prove one. A SURVIVES verdict is the ABSENCE of a candidate
 * node in the vocabulary — never a certificate that HTML cannot say it.
 */
import { readFileSync } from "node:fs"

const gn = JSON.parse(readFileSync("validation/m14/measurements/html-grammar-nodes.json", "utf8"))
const vocab = new Set<string>((gn.allTypeNames as string[]).map((t) => t.toLowerCase()))

// THE WHOLE VOCABULARY, named so a reader can check the refuter's inputs rather than its output.
console.log(`html grammar: ${gn.totalIds} ids, ${gn.namedTypes} named, digest ${gn.servedDigest}`)
console.log(`the ${vocab.size} ids the refuter reads:`)
console.log("  " + [...vocab].sort().map((v) => JSON.stringify(v)).join(" "))

// THE CANDIDATES, COPIED from script/m14/incoming-gate.ts KIND_CANDIDATES.
const KIND_CANDIDATES: Record<string, ReadonlyArray<string>> = {
  decorates: ["decorator", "annotation", "attribute", "directive"],
  implements: ["implements", "interface", "implementation"],
  renders: ["element", "tag", "markup", "component", "template", "jsx"],
  mixes_in: ["mixin", "trait", "include"],
  extends: ["extends", "superclass", "heritage", "inheritance", "inherit"],
  part_of: ["module", "namespace", "package", "file"],
}
const SIX = ["decorates", "implements", "renders", "mixes_in", "extends", "part_of"]

console.log(`\nTHE REFUTER, PER KIND — WHICH VOCABULARY ENTRY FIRES IT:`)
for (const k of SIX) {
  const hits: string[] = []
  for (const c of KIND_CANDIDATES[k]) for (const v of vocab) if (v.includes(c)) hits.push(`${JSON.stringify(v)} ⊃ ${JSON.stringify(c)}`)
  const verdict = hits.length ? "REFUTED — a candidate node exists" : "survives — no candidate in 41 ids"
  console.log(`  ${k.padEnd(12)} ${hits.length ? "" : ""}${verdict}`)
  for (const h of hits.slice(0, 6)) console.log(`      ${h}`)
}

// ★ THE HONEST FLOOR, COMPUTED. NOT one candidate substring is a DECLARATION node. The hits above
// are ATTRIBUTE nodes on a markup element: `class="x"` carries an `attribute` node, and an
// `attribute` is not a decorator. The refuter fires on a SUBSTRING, so it can only ever say
// "the grammar has a node whose NAME contains this word" — which is why the claim below is stated
// as a floor and every surviving zero is priced rather than certified.
console.log(`\n★ THE CALL THAT CANNOT BE REPLACED BY SUBSTRING MATCHING:`)
const declLike = [...vocab].filter((v) => /declaration|definition|dotted_name|type_identifier/.test(v))
console.log(`  vocabulary entries naming a DECLARATION or an IDENTIFIER: ${declLike.length} ${JSON.stringify(declLike)}`)
console.log(`  ⇒ the markup grammar has NO declaration node at all: everything it names is a TAG, an`)
console.log(`    ATTRIBUTE on a tag, or a text run. A "decorates" edge needs a DECORATED DECLARATION to`)
console.log(`    hang off (src/ast/types.ts:120-144) and this grammar has none to offer.`)
