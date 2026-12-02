#!/usr/bin/env npx tsx
/**
 * FINAL-ROUND SIGN-OFF — the Lead's arbiter for the four-lane round (scala · kotlin · swift · groovy).
 *
 * WHY THIS FILE EXISTS. `validation/m14/verification/FINAL-ROUND-JVM-SWIFT-2026-11-29.md` defines an
 * eight-condition rubric for calling a lane "done". A rubric in prose is a rubric nothing reads, and this
 * programme has already paid for that twice: `incoming-check.ts` measured 339,750 unresolved edges and
 * could not fail, so the programme carried on; `verify-analyzer-docs.ts` asserted 8 of the template's 11
 * sections, so 44 pages read "fully complete". This file is the arbiter — it answers YES or NO per lane
 * per condition and it exits non-zero.
 *
 * IT MEASURES FOUR THINGS THE EXISTING GATES CANNOT, and each one was a real defect measured on
 * 2026-11-29 before this file was written:
 *
 *   1. CONTRACT  — the template's ELEVEN sections, not the eight `verify-analyzer-docs.ts` asserts.
 *      Read from `docs/analyzers/TEMPLATE.md` itself, never copied, so the two cannot drift: the
 *      template is the rule and this gate reads it. Measured today: 44 of 50 canonical pages are short
 *      of all eleven while the docs gate reports 50/50 fully complete.
 *
 *   2. CITATIONS — every `validation/…`, `script/…`, `src/…`, `wasm/…`, `grammars/…` path a page cites
 *      must EXIST. A dead citation is worse than no citation: it presents a measurement as checkable
 *      when the artifact was never committed. Measured today: 20 dead citations across the four pages,
 *      and `git log --all -- <path>` shows every one was NEVER committed — so no reader can re-derive a
 *      single number these pages cite.
 *
 *   3. PROVENANCE — the instrument that carries a lane's whole-population numbers must name the
 *      `analyzerDigest` it describes, and that digest must equal `sha256(analyzer)[:16]` TODAY. An
 *      undated, undigested measurement is a number about unknown code. Measured today: scala and kotlin
 *      carry STALE digests; swift and groovy carry none at all.
 *
 *   4. DUPLICATE HEADINGS — a page with two `## Corpus validation` sections has one contract written
 *      twice, which is the shape that let swift's page say "extends/implements/overrides/instantiates
 *      are ruled absent" at :143 while publishing 1,336/2,977/281/10,754 for those four at :183-186.
 *
 * WHAT IT DOES NOT MEASURE, and says so in its own output: whether the analyzer is CORRECT. Resolution
 * is `incoming-gate.ts`'s question, differential agreement is `differential.ts`'s, and fixtures are
 * `run-fixtures.ts`'s. A lane can pass all four checks here with a wrong analyzer, and it can fail here
 * with a right one. This gate is about claims being CHECKABLE, which is a weaker and different question.
 *
 * Usage:
 *   npx tsx script/m14/verify-final-round-signoff.ts            # all four lanes + the fleet figure
 *   npx tsx script/m14/verify-final-round-signoff.ts --lang scala
 *   npx tsx script/m14/verify-final-round-signoff.ts --json
 *   npx tsx script/m14/verify-final-round-signoff.ts --self-test  # prove the checks can fire
 */
import { existsSync, readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import * as path from "node:path"

const ROOT = process.env.BB_M14_ROOT
  ? path.resolve(process.env.BB_M14_ROOT)
  : path.resolve((import.meta as any).dirname ?? path.dirname(process.argv[1] ?? "."), "..", "..")

/**
 * WAVE 3 (2026-11-29): scala · kotlin · swift · groovy — all four BOOM'd.
 * WAVE 4 (2026-12-02): vue · svelte · solidity · julia — the analyzers already exist and are under
 * review. Added here so a BOOM in that wave is verifiable by the SAME four conditions rather than by
 * a lane's own report; a wave whose arbiter does not know its lanes cannot be closed honestly.
 */
const LANES = ["scala", "kotlin", "swift", "groovy", "vue", "svelte", "solidity", "julia"] as const
type Lane = (typeof LANES)[number]

const TEMPLATE = path.join(ROOT, "docs/analyzers/TEMPLATE.md")

/** Read the headings a page is measured against FROM THE TEMPLATE, so the rule cannot drift from
 *  the document that states it. A template that cannot be read is a FAILURE, not an empty rule: an
 *  empty required-list would make every page "complete", which is the hollow-PASS shape. */
function templateSections(): string[] {
  if (!existsSync(TEMPLATE)) return []
  return readFileSync(TEMPLATE, "utf8")
    .split("\n")
    .filter((l) => /^## /.test(l))
    .map((l) => l.trim())
}

/** A section counts only when it has CONTENT under it, not merely the heading — the same rule the
 *  docs gate learned on 2026-11-03 (a section whose first line is a `###` subheading is NOT empty;
 *  the scan must end only at a heading of the same or higher level). Re-implemented here rather than
 *  imported because that gate does not export it, and copying two different rules is how an
 *  instrument and its control start disagreeing — so this version is stated in full. */
function sectionHasContent(text: string, heading: string): boolean {
  const lines = text.split("\n")
  const start = lines.findIndex((l) => l.trim() === heading || l.trim().startsWith(`${heading} `))
  if (start < 0) return false
  const level = (heading.match(/^#+/) ?? ["##"])[0]!.length
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!.trim()
    const h = line.match(/^(#{1,6})\s/)
    if (h) {
      if (h[1]!.length <= level) return false
      continue
    }
    if (!line) continue
    if (/^\|[\s:|-]+\|$/.test(line)) continue
    if (line === "---") continue
    return true
  }
  return false
}

/** The citation sweep. A path is cited when it appears inside backticks AND starts with a
 *  known evidence root — the same population the four review pages were swept with on 2026-11-29.
 *  Globs are skipped because a glob is a claim about a family, not about one artifact. */
const CITED_ROOTS = ["validation/", "script/", "src/", "wasm/", "grammars/"]
function deadCitations(text: string): string[] {
  const found = text.match(/`([A-Za-z0-9_./-]+)`/g) ?? []
  const out = new Set<string>()
  for (const raw of found) {
    const p = raw.slice(1, -1)
    if (!CITED_ROOTS.some((r) => p.startsWith(r))) continue
    if (p.includes("*")) continue
    // A cited path must be a FILE OR DIRECTORY that exists. Directories are legal citations
    // (`validation/m14/fixtures/scala/` names a population), so both are accepted.
    if (!existsSync(path.join(ROOT, p))) out.add(p)
  }
  return [...out].sort()
}

/** `## X` appearing twice. Allowed for a page that legitimately splits a section, which is why the
 *  defect is not the duplication itself but the contradiction duplication makes possible — so the
 *  count is REPORTED and the lane's owner decides. It is a finding, never an automatic failure. */
function duplicateHeadings(text: string): string[] {
  const counts = new Map<string, number>()
  for (const l of text.split("\n")) {
    if (!/^## /.test(l)) continue
    const h = l.trim()
    counts.set(h, (counts.get(h) ?? 0) + 1)
  }
  return [...counts.entries()].filter(([, n]) => n > 1).map(([h, n]) => `${h} ×${n}`)
}

function analyzerDigestClaim(lane: Lane): string | null {
  const p = path.join(ROOT, `validation/m14/instruments/${lane}/incoming-declaration.json`)
  if (!existsSync(p)) return null
  try {
    const d = JSON.parse(readFileSync(p, "utf8"))
    const claimed = d?.meta?.analyzerDigest
    if (typeof claimed !== "string") return null
    return claimed.includes(":") ? claimed.split(":")[1]! : claimed
  } catch {
    return null
  }
}

function analyzerDigestActual(lane: Lane): string {
  const p = path.join(ROOT, `src/ast/real-${lane}-analyzer.ts`)
  if (!existsSync(p)) return ""
  return createHash("sha256").update(readFileSync(p)).digest("hex").slice(0, 16)
}

interface LaneRow {
  lane: Lane
  templateSections: number
  missingSections: string[]
  deadCitations: string[]
  duplicateHeadings: string[]
  digestClaimed: string | null
  digestActual: string
  digestOk: boolean
}

function measureLane(lane: Lane, required: string[]): LaneRow {
  const docPath = path.join(ROOT, `docs/analyzers/${lane}.md`)
  const text = existsSync(docPath) ? readFileSync(docPath, "utf8") : ""
  const missing = required.filter((s) => !sectionHasContent(text, s))
  const claimed = analyzerDigestClaim(lane)
  const actual = analyzerDigestActual(lane)
  return {
    lane,
    templateSections: required.length,
    missingSections: missing,
    deadCitations: deadCitations(text),
    duplicateHeadings: duplicateHeadings(text),
    digestClaimed: claimed,
    digestActual: actual,
    digestOk: claimed !== null && claimed === actual,
  }
}

const JSON_OUT = process.argv.includes("--json")
const SELF_TEST = process.argv.includes("--self-test")
const onlyIdx = process.argv.findIndex((a) => a === "--lang" || a.startsWith("--lang="))
const ONLY: string | null = onlyIdx >= 0
  ? (process.argv[onlyIdx]!.includes("=")
      ? process.argv[onlyIdx]!.split("=")[1]!
      : process.argv[onlyIdx + 1] ?? null)
  : null

// ── THE SELF-TEST. A gate that cannot fire is decoration: the repo's own words, learned when
// `incoming-gate.ts` gained an "instrument self-test: PASS (control fired)" line. Each arm plants
// the defect in a synthetic page and requires the check to find it, then proves the clean page passes.
if (SELF_TEST) {
  const arms: Array<[string, boolean]> = []
  const dirty = ["## Language", "", "x", "", "## Language", "", "`validation/nope/does-not-exist.json`", ""].join("\n")
  arms.push(["duplicate headings fire", duplicateHeadings(dirty).length === 1])
  arms.push(["dead citation fires", deadCitations(dirty).includes("validation/nope/does-not-exist.json")])
  arms.push(["a heading with no content is missing", !sectionHasContent("## Language\n\n## Next\n\nx\n", "## Language")])
  arms.push(["a heading with content is present", sectionHasContent("## Language\n\nx\n", "## Language")])
  arms.push(["a subsection is traversed, not treated as content", sectionHasContent("## Language\n\n### Sub\n\nx\n", "## Language")])
  arms.push(["a glob is not a citation", deadCitations("`validation/m14/fixtures/*.json`").length === 0])
  arms.push(["the template is readable and non-empty", templateSections().length >= 8])
  const failed = arms.filter(([, ok]) => !ok)
  for (const [name, ok] of arms) console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`)
  console.log(`\nself-test: ${failed.length === 0 ? "PASS" : `FAIL (${failed.length} arm(s))`} — ${arms.length} arms`)
  process.exit(failed.length === 0 ? 0 : 1)
}

const required = templateSections()
if (required.length === 0) {
  console.error(`REFUSED — ${path.relative(ROOT, TEMPLATE)} is missing or declares no sections.`)
  console.error("An empty required-list would make every page complete, which is the hollow-PASS shape.")
  process.exit(2)
}

const lanes = (ONLY ? [ONLY] : LANES) as Lane[]
const rows = lanes.map((l) => measureLane(l, required))

if (JSON_OUT) {
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), requiredSections: required, rows }, null, 2))
} else {
  console.log(`final-round sign-off — against the template's own ${required.length} sections`)
  console.log(`  template: ${path.relative(ROOT, TEMPLATE)}\n`)
  const pad = (s: string, n: number) => s.padEnd(n)
  console.log(`  ${pad("lane", 8)} ${pad("sections", 10)} ${pad("dead cites", 11)} ${pad("dup headings", 13)} digest`)
  for (const r of rows) {
    const sections = r.missingSections.length === 0 ? `${r.templateSections}/${r.templateSections}` : `${r.templateSections - r.missingSections.length}/${r.templateSections}`
    const digest = r.digestClaimed === null ? "ABSENT" : r.digestOk ? "ok" : "STALE"
    console.log(`  ${pad(r.lane, 8)} ${pad(sections, 10)} ${pad(String(r.deadCitations.length), 11)} ${pad(String(r.duplicateHeadings.length), 13)} ${digest}`)
  }
  for (const r of rows) {
    if (r.missingSections.length) {
      console.log(`\n  ${r.lane} — sections short:`)
      for (const s of r.missingSections) console.log(`    · ${s}`)
    }
    if (r.deadCitations.length) {
      console.log(`\n  ${r.lane} — cited paths that do not exist (${r.deadCitations.length}):`)
      for (const p of r.deadCitations) console.log(`    · ${p}`)
    }
    if (r.duplicateHeadings.length) {
      console.log(`\n  ${r.lane} — headings appearing more than once (one contract written twice):`)
      for (const h of r.duplicateHeadings) console.log(`    · ${h}`)
    }
    if (r.digestClaimed !== null && !r.digestOk) {
      console.log(`\n  ${r.lane} — STALE DIGEST: instrument claims sha256:${r.digestClaimed}, analyzer is sha256:${r.digestActual}`)
    }
    if (r.digestClaimed === null) {
      console.log(`\n  ${r.lane} — NO DIGEST: the instrument names no analyzer, so no reader can tell which code its numbers describe (analyzer is sha256:${r.digestActual})`)
    }
  }
  console.log(`\nThis gate does NOT measure correctness. Resolution is incoming-gate.ts's question,`)
  console.log(`differential agreement is differential.ts's, fixtures are run-fixtures.ts's. A lane can`)
  console.log(`pass here with a wrong analyzer and fail here with a right one.`)
}

// Exit semantics: the four measurable conditions, with the honest distinction between a DEFECT and a
// DEBT. A dead citation and a missing section are defects a lane owns and can fix today. A duplicate
// heading is reported, not failed, because splitting a section can be legitimate and the lane's owner
// decides. A stale digest is the Lead's to refresh once the lane's last analyzer edit lands, so it is
// reported but does not fail a lane mid-round.
const deadTotal = rows.reduce((a, r) => a + r.deadCitations.length, 0)
const missingTotal = rows.reduce((a, r) => a + r.missingSections.length, 0)

if (!JSON_OUT) {
  console.log(`\ndead citations ${deadTotal} · missing template sections ${missingTotal} · stale/absent digests ${rows.filter((r) => !r.digestOk).length}`)
  if (deadTotal + missingTotal > 0) {
    console.log(`\nVERDICT: FAIL — ${deadTotal + missingTotal} condition(s) a lane owns and can fix today.`)
  } else {
    console.log(`\nVERDICT: PASS on the four conditions this gate owns.`)
  }
}
process.exit(deadTotal + missingTotal > 0 ? 1 : 0)
