// THE GRAMMAR-REFUTER PROBE. It answers two questions with the SHIPPED artefacts, not copies:
//   1. what node types does getParser("javascript").language actually carry?   (measured)
//   2. would the gate's OWN refuter REFUTE a notExpressible claim per kind?    (the table is
//      parsed out of script/m14/incoming-gate.ts at run time, so the probe can never drift from
//      the rule it is testing — a copied rule is a rule that will be fixed in one place only).
import { readFileSync } from "node:fs"
const PANIC = "usage: npx tsx script/m14/incoming-gate.ts"   // the gate runs its CLI on import

const gateSrc = readFileSync("script/m14/incoming-gate.ts", "utf8")
const block = gateSrc.slice(gateSrc.indexOf("const KIND_CANDIDATES"), gateSrc.indexOf("/** One lane's grammar vocabulary"))
const KIND_CANDIDATES = {}
for (const m of block.matchAll(/^\s{2}([a-z_]+):\s*\[([^\]]*)\]/gm)) {
  KIND_CANDIDATES[m[1]] = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1])
}
if (Object.keys(KIND_CANDIDATES).length !== 14) { console.error(`REFUSED — read ${Object.keys(KIND_CANDIDATES).length} of 14 candidate rows out of the gate`); process.exit(2) }

// THE SAME RULE as kindHasGrammarCandidate, on the same data shape.
const hasCandidate = (kind, vocab) => {
  const c = KIND_CANDIDATES[kind]; if (!c) return undefined
  for (const p of c) for (const v of vocab) if (v.includes(p)) return true
  return false
}

const { getParser } = await import("<corpus-root>/mcp/backbencher-brain/src/ast/engine.ts")
const p = await getParser("javascript")
const lang = p.getLanguage ? p.getLanguage() : p.language
const names = []
for (let i = 0; i < lang.nodeTypeCount; i++) names.push(lang.nodeTypeForId(i))
const vocab = new Set(names.map((t) => String(t).toLowerCase()))
const out = { nodeTypes: names.length, kinds: {} }
for (const k of Object.keys(KIND_CANDIDATES)) out.kinds[k] = hasCandidate(k, vocab) ? "REFUTED" : "UNREFUTED"
console.log(JSON.stringify(out, null, 1))
for (const pat of ["module", "part", "namespace", "include", "mixin", "implements", "decorator", "override"]) {
  const hits = names.filter((n) => n.toLowerCase().includes(pat))
  console.log(`PAT ${pat.padEnd(11)} ${String(hits.length).padStart(3)}  ${hits.slice(0, 10).join(",")}`)
}
