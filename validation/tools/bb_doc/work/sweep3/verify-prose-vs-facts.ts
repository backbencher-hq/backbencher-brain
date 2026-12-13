// validation/tools/bb_doc/work/sweep3/verify-prose-vs-facts.ts — DOC-016's gate.
//
// WHAT IT ASSERTS — every COUNT the document states in prose equals the count in
// the SAME payload. bb_doc emits SENTENCES asserting facts, and a sentence is
// believed in a way a number in a column is not, so a summary that disagrees
// with its own body is a wrong claim that reads as measured.
//
// Two surfaces are checked, because they are independently derived:
//
//   A. `summary` — "N file(s) and M symbol(s) in scope, F cited claim(s) across S
//      section(s) from K source(s)". F, S and K are recomputed here from
//      `sections[].facts` and the emitted `citations` array. K is the interesting
//      one: the summary is built BEFORE the emission filter drops citations no
//      fact refers to, so it can outlive the payload it describes.
//   B. each section `prose` — "N claims, ... resting on M source(s) (K symbol)".
//      N is recomputed from that section's own `facts`; M from its `citations`.
//
// The assertions are on the EFFECT (the stated number equals the counted one),
// not on the call succeeding, so a document that answers with a plausible but
// wrong sentence fails.
//
// Usage: BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly \
//   npx tsx validation/tools/bb_doc/work/sweep3/verify-prose-vs-facts.ts
import path from "node:path"
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"

const CORPUS = process.env.BB_DOC_CORPUS ?? "<corpus-root>/bettercap"
const projectPath = path.resolve(CORPUS)
const ctx: any = { projectId: getProjectId(projectPath), projectPath }

const CASES: Array<{ mode: string; target?: string }> = [
  { mode: "symbol", target: "ArpUpdate" },
  { mode: "symbol", target: "NewArpSpoofer" },
  { mode: "symbol", target: "Run" },
  { mode: "file", target: "network/arp.go" },
  { mode: "file", target: "modules/ble/ble_recon.go" },
  { mode: "file", target: "main.go" },
  { mode: "module", target: "network" },
  { mode: "module", target: "modules" },
  { mode: "feature", target: "session" },
  { mode: "api", target: "http" },
  { mode: "api", target: "modules" },
  { mode: "project" },
  { mode: "coverage", target: "network" },
  { mode: "coverage" },
]

let checks = 0
let failed = 0
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else { failed++; console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

/**
 * Pull `<number>` out of the phrase `<number> <marker>`.
 *
 * The marker is a LITERAL NOUN PHRASE and callers must pass the wording the
 * surface actually uses. A `source(s)` marker against section prose that says
 * "3 sources" returns null, and an assertion written `stated === used.size` then
 * compares null to a number and FAILS correctly — but an assertion written
 * `stated === null || stated === used.size` would silently pass forever. This
 * function therefore reports `null` for "no such marker" rather than guessing.
 */
function numberAfter(text: string, marker: string): number | null {
  const at = text.indexOf(marker)
  if (at < 0) return null
  const before = text.slice(0, at).trimEnd()
  const digits = before.split(/[\s(]/).pop() ?? ""
  if (!digits.length) return null
  return [...digits].every((ch) => ch >= "0" && ch <= "9") ? Number(digits) : null
}

/**
 * Section prose writes `resting on N sources (K kind)`, and uses the SINGULAR
 * `1 source` when the count is one. Both wordings must be read: a parser that
 * only knows "sources" returns null on a one-source section, and a gate that
 * treats null as "nothing to check" then skips exactly the small sections.
 *
 * Measured wordings on the reference corpus: "1 source", "13 sources", "9
 * sources", "8 sources", "3 sources", "4 sources", "6 sources".
 */
function sectionSourceCount(prose: string): number | null {
  const plural = numberAfter(prose, "sources")
  if (plural !== null) return plural
  return numberAfter(prose, "source")
}

console.log("PROSE vs FACTS — every stated count against the payload it describes")
console.log(`corpus ${projectPath}`)

const summaryMismatches: string[] = []
const proseMismatches: string[] = []

for (const spec of CASES) {
  const r: any = await handler({ ...spec, format: "json", limit: 20 }, ctx)
  const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
  if (r?.isError === true) { check(`${spec.mode}${spec.target ? ":" + spec.target : ""} answers`, false, text.slice(0, 100)); continue }
  let d: any
  try { d = JSON.parse(text) } catch { check(`${spec.mode}${spec.target ? ":" + spec.target : ""} answers with JSON`, false); continue }
  const label = `${spec.mode}${spec.target ? ":" + spec.target : ""}`

  const sections: any[] = d.sections ?? []
  const emittedCitations: any[] = d.citations ?? []
  const bodyFacts = sections.reduce((n, s) => n + (s.facts?.length ?? 0), 0)
  const summary: string = String(d.summary ?? "")

  // ── 1. the summary's fact count and section count ─────────────────────────
  const statedFacts = numberAfter(summary, "cited claim(s)")
  const statedSections = numberAfter(summary, "section(s)")
  check(`${label}: summary's claim count equals the facts in the body`,
    statedFacts === bodyFacts, `summary says ${statedFacts}, body holds ${bodyFacts}`)
  check(`${label}: summary's section count equals the sections in the body`,
    statedSections === sections.length, `summary says ${statedSections}, body holds ${sections.length}`)

  // ── 2. the summary's SOURCE count vs the citations actually emitted ───────
  //
  // "from K source(s)" describes the answer the caller is reading. The citation
  // list is that answer's sources, so K must equal its length. A summary built
  // before the emission filter describes a document that was never sent.
  const statedSources = numberAfter(summary, "source(s)")
  if (statedSources !== emittedCitations.length) {
    summaryMismatches.push(`${label}: summary says ${statedSources} source(s), payload carries ${emittedCitations.length}`)
  }
  check(`${label}: summary's source count equals the citations emitted`,
    statedSources === emittedCitations.length,
    `summary says ${statedSources}, payload carries ${emittedCitations.length}`)

  // ── 3. each section's claim count and source count ────────────────────────
  for (const section of sections) {
    const prose = String(section.prose ?? "")
    const facts = section.facts?.length ?? 0
    // An EMPTY section explains WHY there is no evidence ("No endpoint is
    // indexed, …") instead of stating a count — that is prose doing its job, not
    // a count that disagrees. The count is only asserted where the section
    // states one, and a section that HOLDS facts must state them.
    const statesCount = prose.includes("claim")
    const statedClaims = numberAfter(prose, "claim")
    if (statesCount) {
      if (statedClaims !== facts) proseMismatches.push(`${label}/${section.id}: prose says ${statedClaims} claim(s), section holds ${facts}`)
      check(`${label}/${section.id}: prose claim count equals this section's facts`,
        statedClaims === facts, `prose says ${statedClaims}, section holds ${facts}`)
    } else {
      check(`${label}/${section.id}: a section with no stated count holds no facts`,
        facts === 0, `prose states no count but the section holds ${facts} fact(s)`)
    }

    // "resting on M sources (K kind)" — M must equal the DISTINCT citations this
    // section's facts actually reference. The marker is the literal "sources"
    // because that is the noun the prose uses; asking for "source(s)" found
    // nothing and made this assertion compare null to null, which is how a gate
    // ships without asserting anything (measured here: the self-test caught it).
    const statedResting = sectionSourceCount(prose)
    if (facts > 0) {
      const used = new Set<string>()
      for (const f of section.facts ?? []) for (const id of f.citationIds ?? []) used.add(String(id))
      check(`${label}/${section.id}: prose's stated source count equals the distinct citations its facts use`,
        statedResting === used.size, `prose says ${statedResting}, facts use ${used.size}`)
    } else {
      check(`${label}/${section.id}: an empty section states no source count`,
        statedResting === null, `prose states ${statedResting} source(s) for an empty section`)
    }
  }
}

console.log("")
if (summaryMismatches.length) {
  console.log(`SUMMARY vs PAYLOAD mismatches (${summaryMismatches.length}):`)
  for (const m of summaryMismatches) console.log(`  ${m}`)
}
if (proseMismatches.length) {
  console.log(`SECTION prose mismatches (${proseMismatches.length}):`)
  for (const m of proseMismatches) console.log(`  ${m}`)
}
console.log(`PROSE VS FACTS: ${checks - failed}/${checks} checks passed`)
if (failed) { console.log(`PROSE VS FACTS: FAIL (${failed})`); process.exit(1) }
console.log("PROSE VS FACTS: PASS — every stated count equals the payload it describes")
process.exit(0)
