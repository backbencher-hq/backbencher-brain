// PROBE: does the ruby grammar carry a candidate node for each of the four kinds ruby's analyzer
// never publishes? Reproduces the gate's own vocabulary producer (script/m14/incoming-gate.ts:2352).
const { getParser } = await import("<corpus-root>/mcp/backbencher-brain/src/ast/engine.ts")
const parser: any = await getParser("ruby" as any)
const L: any = parser?.language ?? parser?.getLanguage?.()
const names: string[] = []
for (let i = 0; i < L.nodeTypeCount; i++) { const t = L.nodeTypeForId?.(i); if (t) names.push(String(t).toLowerCase()) }
const vocab = new Set(names)
console.log(`ruby vocabulary: ${vocab.size} node type ids`)

const KIND_CANDIDATES: Record<string, string[]> = {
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
console.log("\nkind -> candidate hits in the ruby grammar (the gate's rule: substring, either direction)")
for (const [kind, cands] of Object.entries(KIND_CANDIDATES)) {
  const hits: string[] = []
  for (const c of cands) for (const v of vocab) if (v.includes(c)) hits.push(v)
  const uniq = [...new Set(hits)]
  console.log(`${kind.padEnd(13)} candidateNodes=${String(uniq.length).padStart(3)}  ->  ${uniq.slice(0, 12).join(", ")}${uniq.length > 12 ? " ..." : ""}`)
}

// NEGATIVE CONTROL: a word that CANNOT be a node name, so a probe that always says "found" is caught.
const FAKE = ["zzz_no_such_node_type_zzz"]
const fakeHits = FAKE.flatMap((c) => [...vocab].filter((v) => v.includes(c)))
console.log(`\nnegative control (node name that cannot exist): ${fakeHits.length} hit(s) — must be 0`)
