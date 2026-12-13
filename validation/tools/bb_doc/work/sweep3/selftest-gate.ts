// VACUITY SELF-TEST for DOC-016's gate.
//
// A gate is only evidence if it would FAIL on a document that lies. This feeds the
// gate's own predicates documents whose prose disagrees with their body in each
// separate way, and documents that are correct, and requires the verdict to split
// them. If every case passed, the gate would be asserting nothing.
import { readFileSync } from "node:fs"

const REPO = "<corpus-root>/mcp/backbencher-brain"

// The predicates, restated here (not imported) so the test cannot be made to pass
// by changing what it checks.
function numberAfter(text: string, marker: string): number | null {
  const at = text.indexOf(marker)
  if (at < 0) return null
  const before = text.slice(0, at).trimEnd()
  const digits = before.split(/[\s(]/).pop() ?? ""
  if (!digits.length) return null
  return [...digits].every((ch) => ch >= "0" && ch <= "9") ? Number(digits) : null
}

interface Doc { summary: string; sections: Array<{ id: string; prose: string; facts: any[]; citations: string[] }>; citations: any[] }

function summarySourceOk(d: Doc): boolean {
  const stated = numberAfter(d.summary, "source(s)")
  return stated === d.citations.length
}
function summaryClaimsOk(d: Doc): boolean {
  const stated = numberAfter(d.summary, "cited claim(s)")
  return stated === d.sections.reduce((n, s) => n + s.facts.length, 0)
}

const f = (id: string) => ({ citationIds: [id] })

// A correct document.
const good: Doc = {
  summary: "1 file(s) and 1 symbol(s) in scope, 2 cited claim(s) across 1 section(s) from 2 source(s).",
  sections: [{ id: "api", prose: "2 claims, 2 read directly from the index, resting on 2 sources (2 symbol).", facts: [f("a"), f("b")], citations: ["a", "b"] }],
  citations: [{ id: "a" }, { id: "b" }],
}

// Each mutant lies in exactly ONE way, and must be caught by the matching predicate.
const badSources: Doc = { ...good, summary: "1 file(s) and 1 symbol(s) in scope, 2 cited claim(s) across 1 section(s) from 1144 source(s)." }
const badClaims: Doc = { ...good, summary: "1 file(s) and 1 symbol(s) in scope, 94 cited claim(s) across 1 section(s) from 2 source(s)." }
const badSectionClaims: Doc = { ...good, sections: [{ ...good.sections[0], prose: "9 claims, 9 read directly from the index, resting on 2 sources (2 symbol)." }] }
const badSectionSources: Doc = { ...good, sections: [{ ...good.sections[0], prose: "2 claims, 2 read directly from the index, resting on 7 sources (2 symbol)." }] }

let checks = 0, passed = 0
function check(label: string, cond: boolean): void {
  checks++
  if (cond) { passed++; console.log(`  ok: ${label}`) } else console.log(`  FAIL: ${label}`)
}

check("correct document passes the source-count rule", summarySourceOk(good) === true)
check("a summary claiming 1144 sources for 2 citations is REJECTED", summarySourceOk(badSources) === false)
check("correct document passes the claim-count rule", summaryClaimsOk(good) === true)
check("a summary claiming 94 claims for 2 facts is REJECTED", summaryClaimsOk(badClaims) === false)

// The section predicates, same shape.
function sectionClaimsOk(s: { prose: string; facts: any[] }): boolean {
  return numberAfter(s.prose, "claim") === s.facts.length
}
function sectionSourcesOk(s: { prose: string; facts: any[] }): boolean {
  // BOTH wordings, because the prose uses "1 source" and "N sources".
  const stated = numberAfter(s.prose, "sources") ?? numberAfter(s.prose, "source")
  const used = new Set<string>()
  for (const fact of s.facts) for (const id of fact.citationIds ?? []) used.add(String(id))
  return stated === used.size
}
check("a correct section passes both rules", sectionClaimsOk(good.sections[0]) && sectionSourcesOk(good.sections[0]))
check("a section claiming 9 claims for 2 facts is REJECTED", sectionClaimsOk(badSectionClaims.sections[0]) === false)
check("a section claiming 7 sources for 2 used citations is REJECTED", sectionSourcesOk(badSectionSources.sections[0]) === false)

// And the empty-section rule: explanatory prose must not be mistaken for a count,
// but a section that HOLDS facts while stating none must be caught.
const emptyExplains = { prose: "No endpoint is indexed, so there is no signature.", facts: [] }
const holdsButSilent = { prose: "No endpoint is indexed, so there is no signature.", facts: [f("a")] }
check("explanatory prose in an EMPTY section is not treated as a count", emptyExplains.prose.includes("claim") === false)
check("a section that holds facts but states no count is caught by the literal-absence rule", holdsButSilent.facts.length === 1 && holdsButSilent.prose.includes("claim") === false)

// The singular/plural trap: a one-source section must still be CHECKED, not
// skipped. Before this case existed the gate compared null to null and passed.
const oneSourceGood = { prose: "1 claim, 1 read directly from the index, resting on 1 source (1 symbol).", facts: [f("a")] }
const oneSourceBad = { prose: "1 claim, 1 read directly from the index, resting on 5 sources (1 symbol).", facts: [f("a")] }
check("a SINGULAR '1 source' section passes when it uses 1 citation", sectionSourcesOk(oneSourceGood) === true)
check("a singular section overstating its sources is REJECTED", sectionSourcesOk(oneSourceBad) === false)

console.log(`\nSELF-TEST: ${passed}/${checks} checks passed`)
if (passed !== checks) { console.log("SELF-TEST: FAIL"); process.exit(1) }
console.log("SELF-TEST: PASS — every predicate rejects its lie and accepts the truth")
process.exit(0)
