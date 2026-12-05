/**
 * THE GRAMMAR CANDIDATES for each syntactic kind: the substring evidence that a language's own
 * vocabulary COULD carry it. Deliberately generous — a hit here only says "the grammar has a node
 * that might name this", which is exactly enough to REFUTE a `notExpressible` claim and no more.
 */
export const KIND_CANDIDATES: Record<string, ReadonlyArray<string>> = {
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

/** One lane's grammar vocabulary, lowercased. `undefined` = the caller could not read it. */
export function grammarVocabulary(nodeTypes: ReadonlyArray<string> | undefined): Set<string> | undefined {
  if (!nodeTypes || nodeTypes.length === 0) return undefined
  return new Set(nodeTypes.map((t) => String(t).toLowerCase()))
}

/**
 * DOES THE GRAMMAR CARRY A NODE THAT COULD CARRY THIS KIND? A `true` REFUTES a `notExpressible`
 * claim. A `false` does NOT establish one — `undefined` vocabulary means the question was not
 * asked, and `[]` means no candidate was found, and the two are reported differently.
 */
export function kindHasGrammarCandidate(kind: string, vocab: Set<string> | undefined): boolean | undefined {
  if (!vocab) return undefined
  const cands = KIND_CANDIDATES[kind]
  if (!cands) return undefined
  for (const c of cands) for (const v of vocab) if (v.includes(c)) return true
  return false
}
