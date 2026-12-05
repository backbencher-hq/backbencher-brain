#!/usr/bin/env bun
/**
 * THE GRAMMAR REFUTER'S INPUT for the three data/config lanes — json, yaml, clean.
 *
 * WHY THIS IS A SCRIPT AND NOT A PARAGRAPH. Clause 6 lets a lane rule a kind `notExpressible`,
 * and the gate REFUTES that claim when the language's own grammar carries a candidate node
 * (`kindHasGrammarCandidate`, incoming-gate.ts). So the refuter's answer has to be a measurement
 * over the LIVE parser, taken with the SAME candidate table the gate uses — not a list typed into
 * a doc from memory. This script reads `nodeTypeCount`/`nodeTypeForId` off `getParser(lang)` and
 * reproduces the gate's substring test exactly.
 *
 * ⚠ THE FLOOR, restated because it is the whole reason the output is shaped this way: a node list
 * can REFUTE an inexpressibility claim (a candidate node exists) and can NEVER PROVE one (absence
 * of a candidate is not evidence of absence). `candidateNodes: []` therefore means UNREFUTED, never
 * "proven absent", and the field names say so.
 *
 * Usage: bun script/m14/datafmt-kind-vocab.mts clean json yaml
 *        (writes JSON lines to stdout; redirect into validation/m14/measurements/)
 */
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
const { getParser } = await import("../../src/ast/engine.ts")
const langs = process.argv.slice(2)
if (langs.length === 0) { console.error("usage: bun script/m14/datafmt-kind-vocab.mts <lang...>"); process.exit(2) }
for (const lang of langs) {
  const parser: any = await getParser(lang as any)
  const L: any = parser?.language ?? parser?.getLanguage?.()
  const ids = Number(L?.nodeTypeCount ?? 0)
  const all: string[] = []
  for (let i = 0; i < ids; i++) { const t = L.nodeTypeForId?.(i); if (t) all.push(String(t)) }
  const vocab = [...new Set(all.map((t) => t.toLowerCase()))].sort()
  const candidates: Record<string, string[]> = {}
  for (const [kind, cands] of Object.entries(KIND_CANDIDATES)) {
    candidates[kind] = vocab.filter((v) => cands.some((c) => v.includes(c)))
  }
  console.log(JSON.stringify({
    instrument: "script/m14/datafmt-kind-vocab.mts (kindHasGrammarCandidate's own candidate table, read off the live parser)",
    lang,
    nodeTypeCount: ids,
    uniqueLowerNames: vocab.length,
    allNodeNames: all,
    candidateNodes: candidates,
    floor: "a non-empty candidateNodes[kind] REFUTES a notExpressible claim for that kind; empty means UNREFUTED, never proven",
  }))
}
