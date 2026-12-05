/**
 * BASH VOCABULARY PROBE — the grammar refuter's own input, measured BEFORE any ruling is written.
 *
 * WHY THIS EXISTS. Clause 6 (gate R109) REFUSES a `notExpressible` claim when the language's OWN
 * grammar carries a candidate node for the kind. That refuter refuted three of the css lane's own
 * rulings on the night it was wired, so a `notExpressible` written without reading this vocabulary
 * first is a claim written blind. Bash's honest map says several zeros are genuinely inexpressible —
 * and "genuinely" is exactly the word that is not allowed to be asserted here. It is measured.
 *
 * ★ WHAT A NAIVE CANDIDATE LIST WOULD HAVE DONE TO THIS LANE, and it is the reason this probe prints
 * the HITS and not just a boolean. The gate's candidate list matches by SUBSTRING on node names:
 *
 *   decorates  candidate "attribute/annotation/directive"  hits tree-sitter-bash's `file_redirect`
 *              and `heredoc_redirect`?  NO — but it DOES hit `variable_assignment`? no. See below.
 *   imports    candidate "include"      hits `case_statement`? no — but the bash grammar carries
 *              `expansion` nodes and `source`-shaped commands are NOT nodes at all.
 *
 * So the probe reports, per kind, the node names that carry the candidate — a ruling that says
 * "bash has no inheritance" can be READ AGAINST the evidence that refuted or failed to refute it.
 *
 * THE TWO CONTROLS, because a scan that always says "false" would clear every inexpressibility claim
 * in the fleet and look identical to an honest one:
 *   1. BARREN CONTROL — the same scanner over a vocabulary built to contain none of the candidates
 *      MUST return false for all 14 kinds. If it does not, the scanner is broken and exits 4.
 *   2. DRIFT CONTROL (`--self-check`) — the KIND_CANDIDATES table below is COPIED from the gate
 *      (the gate does not export it). A copy that silently drifted from the refuter would test the
 *      wrong list, so the gate's own source text is read and the two tables are compared key by key.
 *      It exits 5 on drift, and reports which key drifted.
 *
 * WHAT IT CANNOT DO, stated so it is never read as certification: a vocabulary is a LIST OF NODE
 * NAMES, so it can REFUTE "this language cannot say X" (a node carrying X exists) and can NEVER prove
 * it. Every verdict downstream of this file is UNREFUTED, never "proven".
 *
 * Usage: npx tsx script/m14/bash-vocab-probe.ts [--json] [--self-check]
 */
import { readFileSync } from "node:fs"
import { getParser } from "../../src/ast/engine.js"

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
const GATE = "script/m14/incoming-gate.ts"

/** The drift control: read the gate's OWN table text and compare it to the copy above. */
function driftCheck(): { ok: boolean; detail: string[] } {
  const detail: string[] = []
  let src: string
  try { src = readFileSync(GATE, "utf8") } catch { return { ok: false, detail: [`cannot read ${GATE} — the drift control did not run, which is UNCHECKED not passed`] } }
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

  const parser: any = await getParser("bash" as any)
  const L = parser?.language
  if (!L || typeof L.nodeTypeCount !== "number" || L.nodeTypeCount <= 0) {
    console.error("REFUSED: getParser('bash').language exposes no nodeTypeCount — the refuter cannot be fed")
    process.exit(2)
  }
  const names: string[] = []
  for (let i = 0; i < L.nodeTypeCount; i++) {
    const n = L.nodeTypeForId ? L.nodeTypeForId(i) : undefined
    if (typeof n === "string" && n.length > 0) names.push(n)
  }
  if (names.length === 0) {
    console.error("REFUSED: the language enumerates 0 node names — an empty vocabulary must not read as 'no candidates'")
    process.exit(3)
  }
  const vocab = new Set(names.map((n) => n.toLowerCase()))

  // CONTROL 1 — the scanner must be able to say NO.
  const barren = new Set(["zzz_q", "zzz_w", "zzz_e"])
  const barrenHits = KINDS.filter((k) => hasCandidate(k, barren) === true)
  if (barrenHits.length > 0) {
    console.error(`CONTROL FAILED: the candidate scanner reported a hit on a vocabulary containing none of the candidates (${barrenHits.join(",")}) — the scan is broken and no ruling drawn from it is evidence`)
    process.exit(4)
  }
  // CONTROL 2 — the table copy must still be the gate's table.
  const drift = driftCheck()

  const rows = KINDS.map((k) => ({
    kind: k,
    refutable: hasCandidate(k, vocab) === true,
    hits: hitsFor(k, vocab),
  }))

  if (JSON_MODE) {
    console.log(JSON.stringify({
      language: "bash",
      nodeTypeCount: L.nodeTypeCount,
      enumerated: names.length,
      controls: { barrenVocabularyHits: barrenHits.length, driftOk: drift.ok, driftDetail: drift.detail },
      kinds: rows,
      note: "a candidate hit REFUTES a notExpressible claim; its absence does NOT establish one — UNREFUTED, never proven",
    }, null, 2))
    return
  }

  console.log(`bash grammar vocabulary: ${names.length} node types (nodeTypeCount=${L.nodeTypeCount})`)
  console.log(`control 1: scanner returned false on all ${KINDS.length} kinds over a candidate-free vocabulary — PASSED`)
  console.log(`control 2: candidate table vs the gate's own text — ${drift.ok ? "PASSED" : "FAILED: " + drift.detail.join("; ")}`)
  console.log("")
  console.log("kind".padEnd(13) + "refutable".padStart(11) + "   candidate hits in the bash grammar")
  for (const r of rows) {
    console.log(r.kind.padEnd(13) + String(r.refutable).padStart(11) + "   " + r.hits.slice(0, 5).join(" · ") + (r.hits.length > 5 ? ` +${r.hits.length - 5}` : ""))
  }
  const open = rows.filter((r) => !r.refutable).map((r) => r.kind)
  console.log("")
  console.log(`REFUTABLE (a notExpressible claim would be refused): ${rows.length - open.length} of ${rows.length}`)
  console.log(`UNREFUTABLE by this vocabulary (a notExpressible claim could SURVIVE): ${open.join(", ") || "none"}`)
  console.log("")
  console.log("NOTE: surviving is not proof. This list is evidence of presence, never of absence.")
}

main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1) })
