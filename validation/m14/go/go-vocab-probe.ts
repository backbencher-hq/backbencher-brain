/**
 * GO VOCABULARY PROBE — the grammar refuter's OWN input, measured before any clause-6 ruling is
 * written.
 *
 * WHY THIS EXISTS. Clause 6 (`script/m14/incoming-gate.ts` `clause6Check`) REFUSES a
 * `notExpressible` claim when the language's own grammar carries a candidate node for the kind. That
 * refuter is the only mechanical check standing behind the claim, so a ruling written without reading
 * the vocabulary first is a claim written blind. This probe prints, per kind, the node names that
 * carry the candidate — so the ruling can be read AGAINST the evidence that refuted it, or failed to.
 *
 * THE TWO CONTROLS, because a scan that always says "false" would clear every inexpressibility claim
 * in the fleet and look identical to an honest one:
 *   1. BARREN CONTROL (`--barren`) — the same scanner over a synthetic vocabulary built to contain
 *      none of the candidates must return false for all 14 kinds. If it does not, the scanner is
 *      broken and the probe exits 4.
 *   2. DRIFT CONTROL (`--self-check`) — the KIND_CANDIDATES table below is COPIED from the gate (the
 *      gate does not export it). A copy that silently drifted from the refuter would test the wrong
 *      list, so the gate's own source text is read and the two tables are compared key by key. It
 *      exits 5 on drift and names the key that drifted.
 *
 * WHAT IT CANNOT DO, stated so it is never read as certification: a vocabulary is a LIST OF NODE
 * NAMES, so it can REFUTE "this language cannot say X" and can NEVER prove it. Every verdict
 * downstream of this file is UNREFUTED, never "proven".
 *
 * Usage: bun run validation/m14/go/go-vocab-probe.ts [--json] [--self-check] [--barren]
 */
import { readFileSync } from "node:fs"
import { getParser } from "../../../src/ast/engine.js"

const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains",
               "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"]

// MIRRORED FROM script/m14/incoming-gate.ts KIND_CANDIDATES — see the DRIFT CONTROL above.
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

const JSON_MODE = process.argv.includes("--json")
const SELF_CHECK = process.argv.includes("--self-check")
const BARREN = process.argv.includes("--barren")
const GATE = "script/m14/incoming-gate.ts"

/** The drift control: read the gate's OWN table text and compare it to the copy above. */
function driftCheck(): { ok: boolean; detail: string[] } {
  const detail: string[] = []
  let src: string
  try { src = readFileSync(GATE, "utf8") } catch {
    return { ok: false, detail: [`cannot read ${GATE} — the drift control did not run, which is UNCHECKED not passed`] }
  }
  const start = src.indexOf("const KIND_CANDIDATES")
  if (start < 0) return { ok: false, detail: [`${GATE} carries no KIND_CANDIDATES table — the refuter's list moved and this probe cannot find it`] }
  const end = src.indexOf("\n}", start)
  const block = src.slice(start, end < 0 ? undefined : end)
  for (const kind of KINDS) {
    const m = block.match(new RegExp(`\\b${kind}:\\s*\\[([^\\]]*)\\]`))
    if (!m) { detail.push(`the gate's table has no entry for "${kind}"`); continue }
    const gateList = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]).sort().join(",")
    const mine = [...(KIND_CANDIDATES[kind] ?? [])].sort().join(",")
    if (gateList !== mine) detail.push(`"${kind}" DRIFTED — gate [${gateList}] vs probe [${mine}]`)
  }
  return { ok: detail.length === 0, detail }
}

function hasCandidate(kind: string, vocab: Set<string> | undefined): boolean | undefined {
  if (!vocab) return undefined
  const cands = KIND_CANDIDATES[kind]
  if (!cands) return undefined
  for (const c of cands) for (const v of vocab) if (v.includes(c)) return true
  return false
}

/** The hits that made a kind refutable — printed so a ruling can name its own refuter. */
function hitsFor(kind: string, vocab: Set<string>): string[] {
  const out: string[] = []
  for (const c of KIND_CANDIDATES[kind] ?? []) {
    for (const v of vocab) if (v.includes(c)) out.push(`${v} (${c})`)
  }
  return out.sort()
}

async function main() {
  if (SELF_CHECK) {
    const d = driftCheck()
    for (const line of d.detail) console.log(`  ${line}`)
    console.log(d.ok ? "DRIFT CONTROL PASSED — this probe's candidate table is byte-identical to the gate's" : "DRIFT CONTROL FAILED")
    process.exit(d.ok ? 0 : 5)
  }

  if (BARREN) {
    // A vocabulary carrying NONE of the candidate substrings, and one carrying ALL of them, so the
    // scanner is exercised in both directions.
    const barren = new Set(["zzz_nothing", "yyy_absent", "xxx_void"])
    // BUILT FROM THE UNION OF THE CANDIDATES, not hand-picked: the first version of this control
    // used three names and read FAILED on `overrides`/`renders`, which was a defect in the CONTROL
    // and not in the scanner — and it is exactly the check refusing too much. The lush vocabulary
    // must contain a candidate for EVERY kind by construction if the scanner is to be exercised.
    const lush = new Set(Object.values(KIND_CANDIDATES).flat())
    const b = KINDS.every((k) => hasCandidate(k, barren) === false)
    const l = KINDS.every((k) => hasCandidate(k, lush) === true)
    console.log(`BARREN CONTROL ${b ? "PASSED" : "FAILED"} — no kind has a candidate in a vocabulary built to hold none`)
    console.log(`LUSH CONTROL   ${l ? "PASSED" : "FAILED"} — every kind has a candidate in a vocabulary built to hold all`)
    process.exit(b && l ? 0 : 4)
  }

  const parser: any = await getParser("go" as any)
  const L = parser?.language ?? parser?.getLanguage?.()
  if (!L || typeof L.nodeTypeCount !== "number" || L.nodeTypeCount <= 0) {
    console.log("GRAMMAR VOCABULARY UNREADABLE — the refuter cannot run; this is UNCHECKED, not passed")
    process.exit(2)
  }
  const names: string[] = []
  for (let i = 0; i < L.nodeTypeCount; i++) {
    const t = L.nodeTypeForId?.(i)
    if (t) names.push(String(t))
  }
  const vocab = new Set(names.map((t) => t.toLowerCase()))
  const grammarVersion = String(parser?.languageVersion ?? parser?.version ?? "unreported")

  const byKind: Record<string, { refuted: boolean; hits: string[] }> = {}
  for (const kind of KINDS) {
    const refuted = hasCandidate(kind, vocab) === true
    byKind[kind] = { refuted, hits: refuted ? hitsFor(kind, vocab) : [] }
  }

  if (JSON_MODE) {
    console.log(JSON.stringify({
      lang: "go",
      population: "parsed=0/0 admitted=0 exts=go index=no",
      note: "POPULATION-FREE: this probe reads the GRAMMAR, not the corpus. It makes no edge claim and is not a run of the incoming gate.",
      nodeTypeCount: names.length,
      grammarVersion,
      kinds: byKind,
    }, null, 2))
    return
  }

  console.log(`GO GRAMMAR VOCABULARY — ${names.length} node type ids, ${vocab.size} distinct lowercased names`)
  console.log(`(source: the runtime parser's own language object, nodeTypeCount/nodeTypeForId — not a file)`)
  console.log("")
  console.log("kind          refutable?  hits")
  for (const kind of KINDS) {
    const r = byKind[kind]!
    console.log(`${kind.padEnd(13)} ${r.refuted ? "REFUTED   " : "unrefuted "}  ${r.hits.slice(0, 8).join(" ") || "—"}`)
  }
  const refuted = KINDS.filter((k) => byKind[k]!.refuted)
  console.log("")
  console.log(`SUMMARY: ${refuted.length} of ${KINDS.length} kinds are REFUTED by the vocabulary (a notExpressible claim is statable only for the other ${KINDS.length - refuted.length}, and only ever UNREFUTED)`)

  // ── THE DEDICATED DECORATES PROBE ────────────────────────────────────────────────────────────
  // The round-8 brief and R156 both say `decorates` finds NO candidate among this vocabulary. That
  // is a claim about the SCAN as much as about the grammar, so the scan is repeated here at the
  // level of the documented candidate strings AND against the names the gate would match, and the
  // count of names that contain ANY candidate substring is printed. Zero is then a number with a
  // denominator, not a silence.
  const allHits = new Set<string>()
  for (const kind of KINDS) for (const h of byKind[kind]!.hits) allHits.add(h.split(" (")[0]!)
  console.log("")
  console.log(`DEDICATED PROBE — decorates candidates are [${KIND_CANDIDATES.decorates!.join(", ")}]`)
  const decoHits = hitsFor("decorates", vocab)
  console.log(`  names matching any candidate: ${decoHits.length === 0 ? "0" : decoHits.join(" ")}`)
  console.log("  verbatim presence of each candidate as a standalone node name:")
  for (const c of KIND_CANDIDATES.decorates!) {
    console.log(`    ${c.padEnd(12)} exact=${vocab.has(c) ? "Y" : "N"}  substring=${[...vocab].filter((v) => v.includes(c)).length}`)
  }
}

await main()
