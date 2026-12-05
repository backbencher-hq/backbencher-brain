/**
 * julia refuter-vocabulary probe — MEASURE the exact vocabulary the clause-6 refuter will see.
 *
 * WHY. `clause6Check` refutes a `notExpressible` claim by asking whether the language's OWN grammar
 * carries a node whose name contains one of `KIND_CANDIDATES[kind]`. That is a SUBSTRING test over a
 * lowercased node-name list, so a claim is refuted by the GRAMMAR and not by prose. A lane that
 * writes `notExpressible` without measuring this list is guessing at the refuter's answer.
 *
 * WHY IT DOES NOT IMPORT THE GATE. `script/m14/incoming-gate.ts` has no main guard: importing it
 * runs a whole arm (MEASURED — the first version of this probe imported it and printed the gate's
 * usage banner instead of a table). So the probe imports only `getParser`, and reads the gate's
 * `KIND_CANDIDATES` out of the gate's OWN SOURCE TEXT at run time. If that table is ever edited,
 * the probe compares it against the copy below and REFUSES rather than silently measuring a
 * refuter that is no longer the arbiter's.
 *
 * IT CAN FAIL. Five controls are planted before any julia row is trusted:
 *   1. a vocabulary carrying 'element' MUST refute `renders`   (the refute path is live)
 *   2. a vocabulary with no render candidate MUST NOT refute    (the path is not always-on)
 *   3. an unread vocabulary MUST report UNCHECKED (undefined)   (missing != passed)
 *   4. 'include_expression' MUST refute `mixes_in`              (the second zero's path is live)
 *   5. 'abstract_inheritance' MUST refute `extends`             (the substring rule is the stated one)
 * Any control misbehaving exits 3 with NO julia table, so a broken probe cannot read as "unrefuted".
 *
 * IT CANNOT PROVE. A node list is evidence of PRESENCE, never of ABSENCE. The output word is
 * UNREFUTED, never "proven" — the same floor the gate prints.
 *
 * Usage: npx tsx validation/m14/fixtures/julia/refuter-vocab-probe.ts
 */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { getParser } from "../../../../src/ast/engine"

const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains",
               "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"] as const

// ── the arbiter's substring rule, reproduced so it can be PINNED against the gate's source ──────
const hasCandidate = (kind: string, vocab: Set<string> | undefined): boolean | undefined => {
  if (!vocab) return undefined
  const cands = CAND[kind]
  if (!cands) return undefined
  for (const c of cands) for (const v of vocab) if (v.includes(c)) return true
  return false
}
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

// ── DRIFT CHECK: the copy above must still be the gate's table ─────────────────────────────────
{
  const gateSrc = readFileSync(resolve(process.cwd(), "script/m14/incoming-gate.ts"), "utf8")
  const m = gateSrc.match(/const KIND_CANDIDATES[^{]*\{([\s\S]*?)\n\}/)
  if (!m) { console.error("REFUSED: could not locate KIND_CANDIDATES in script/m14/incoming-gate.ts — the refuter's rule is unread, so nothing below is evidence"); process.exit(3) }
  const drift: string[] = []
  for (const kind of KINDS) {
    const row = m[1].match(new RegExp(`\\b${kind}:\\s*\\[([^\\]]*)\\]`))
    if (!row) { drift.push(`${kind}: absent from the gate's table`); continue }
    const gateList = [...row[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])
    if (JSON.stringify(gateList) !== JSON.stringify(CAND[kind])) drift.push(`${kind}: gate=[${gateList}] probe=[${CAND[kind]}]`)
  }
  if (drift.length > 0) {
    console.error("REFUSED: this probe's candidate table has DRIFTED from the gate's — measuring either would be a claim about a refuter that is not the arbiter's:")
    for (const d of drift) console.error("  " + d)
    process.exit(3)
  }
  console.error(`drift check: 14/14 candidate rows match the gate's own KIND_CANDIDATES`)
}

// ── CONTROLS ──────────────────────────────────────────────────────────────────────────────────
const ctlFail: string[] = []
{
  if (hasCandidate("renders", new Set(["element", "jsx_element"])) !== true) ctlFail.push("control 1: a vocabulary carrying 'element' did NOT refute renders")
  if (hasCandidate("renders", new Set(["call_expression", "identifier"])) !== false) ctlFail.push("control 2: a vocabulary with no render candidate DID refute renders")
  if (hasCandidate("renders", undefined) !== undefined) ctlFail.push("control 3: an unread vocabulary did not report UNCHECKED (undefined)")
  if (hasCandidate("mixes_in", new Set(["include_expression"])) !== true) ctlFail.push("control 4: a vocabulary carrying 'include' did NOT refute mixes_in")
  if (hasCandidate("extends", new Set(["abstract_inheritance"])) !== true) ctlFail.push("control 5: a compound name containing 'inherit' did NOT refute extends")
}
if (ctlFail.length > 0) {
  console.error("PROBE REFUSED — the refuter's own branches did not behave, so no julia number below is evidence:")
  for (const f of ctlFail) console.error("  " + f)
  process.exit(3)
}
console.error("controls: 5/5 fired (refute path live, non-refute path live, UNCHECKED path live, substring rule pinned)")
// ─────────────────────────────────────────────────────────────────────────────────────────────

const parser: any = await getParser("julia" as any)
const L: any = parser?.language ?? parser?.getLanguage?.()
const count = Number(L?.nodeTypeCount ?? 0)
const names: string[] = []
for (let i = 0; i < count; i++) {
  const t = L?.nodeTypeForId?.(i)
  if (t) names.push(String(t).toLowerCase())
}
const unique = new Set(names)
const vocab = unique.size > 0 ? unique : undefined
if (!vocab) { console.error("REFUSED: the wired julia grammar exposed 0 node types — UNCHECKED, not unrefuted"); process.exit(4) }

console.log(`julia grammar vocabulary: ${count} ids, ${unique.size} unique names`)
console.log("")
console.log("kind          candidates reached (names containing a candidate)          refuter verdict")
console.log("-".repeat(110))
const results: Record<string, { verdict: "REFUTED" | "UNREFUTED"; hits: string[] }> = {}
for (const k of KINDS) {
  const has = hasCandidate(k, vocab)
  const hits = [...unique].filter((v) => CAND[k].some((c) => v.includes(c))).sort()
  results[k] = { verdict: has === true ? "REFUTED" : "UNREFUTED", hits }
  const shown = hits.length === 0 ? "-- none --" : hits.slice(0, 5).join(", ") + (hits.length > 5 ? ` (+${hits.length - 5} more)` : "")
  console.log(`${k.padEnd(13)} ${shown.padEnd(58)} ${has === true ? "REFUTED (expressible)" : "UNREFUTED"}`)
}
console.log("")
console.log("REFUTED  => a notExpressible verdict for that kind would be REJECTED by clause 6.")
console.log("UNREFUTED is NOT 'not expressible' — absence of a candidate node is not evidence of absence.")
console.log(JSON.stringify({ vocabularyIds: count, vocabularyUnique: unique.size, results }, null, 2))
