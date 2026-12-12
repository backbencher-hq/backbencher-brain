// XLNG SWEEP — the EVIDENCE-TIER AUDIT, and the candidate/counter contradiction.
//
// WHY THIS FILE EXISTS. `bb_cross_language`'s whole product is the claim that it "never
// infers, guesses, or aspires": every stored cross-language fact carries an evidence TIER and
// a bridge mechanism, and a reader cannot hand-check a cross-language edge as easily as a
// caller edge, so an over-claimed tier is trusted when it should not be. The lane gate asserts
// the FORMAT of those fields; this audit asserts them against the STORE, row by row, and
// against the SOURCE BYTES where a mechanism makes a checkable claim.
//
// WHAT IT CHECKS (each independent of the tool's own counter):
//   1. TIER vs MECHANISM — the tier the answer prints must equal the tier the store's own
//      bridge mechanism evidences, recomputed here from `evidence_tier.ts`'s table. A fact at a
//      HIGHER tier than its mechanism supports is over-claiming confidence.
//   2. CANDIDATE vs ITS CONTRACT — the agent projection states that `candidate` is "always
//      false BY CONSTRUCTION" (the drop above it returns null for every candidate-with-no-call-
//      site), and `nameOnlyCandidateCount` counts the rows it dropped. If a printed fact carries
//      `candidate: true`, one of those two declarations is false.
//   3. THE SOURCE BYTES — for a `name-resolution` (inferred) fact, read the claimed call site
//      and report what is actually on that line, so the reader can see whether the number points
//      at the bridge or at something else.
//
// Run:
//   BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly \
//     bun run validation/tools/bb_cross_language/work/xlng-tier-audit.mts
// Exit 1 when an over-claim is found; 0 when every sampled fact is honest; 2 when the corpus
// holds no flagged rows (nothing to audit — the state that would make a green run vacuous).
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { mechanismTier, isCandidateRow, classifyTier } from "../../../../src/lsp/evidence_tier"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const CORPUS = process.env.XLNG_CORPUS ?? "<corpus-root>/bettercap"
const DB = process.env.XLNG_DB ?? path.join(REPO, ".bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db")
const SAMPLE = Number(process.env.XLNG_SAMPLE ?? 12)

const sql = (q: string): string[][] => {
  const r = spawnSync("sqlite3", [`file:${DB}?mode=ro`, "-separator", "\u001f", q], { encoding: "utf8" })
  if (r.status !== 0) throw new Error(`sqlite failed: ${r.stderr}`)
  return (r.stdout ?? "").trim().split("\n").filter(Boolean).map((line) => line.split("\u001f"))
}

const ask = (name: string): any => {
  const r = spawnSync("node", ["bin/bb", "tool", "bb_cross_language", "--dir", CORPUS, "--args", JSON.stringify({ symbol: name })], {
    cwd: REPO, encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1" }, timeout: 300_000, maxBuffer: 32e6,
  })
  const text = `${r.stdout ?? ""}`
  const start = text.indexOf("{")
  if (start < 0) return null
  return JSON.parse(text.slice(start))
}

// ── 0 · the census, so a green run cannot be confused with an empty corpus ──────────────
const flagged = Number(sql(`SELECT COUNT(*) FROM brain_relationship WHERE is_cross_language=1`)[0][0])
const mechanisms = sql(`SELECT COALESCE(bridge_mechanism,'(null)'), COUNT(*) FROM brain_relationship WHERE is_cross_language=1 GROUP BY 1 ORDER BY 2 DESC`)
console.log(`STORE: ${flagged} flagged cross-language row(s)`)
for (const [m, n] of mechanisms) console.log(`  mechanism ${m}: ${n}`)
if (flagged === 0) {
  console.error("XLNG TIER AUDIT: VACUOUS — no flagged rows, so no tier can be audited")
  process.exit(2)
}

// ── 1 · sample emitted facts and audit each against the store ───────────────────────────
const names = sql(`SELECT DISTINCT s.name FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id WHERE r.is_cross_language=1 ORDER BY s.name LIMIT ${SAMPLE}`).map((r) => r[0])

type Finding = { kind: string; symbol: string; detail: string }
const findings: Finding[] = []
let factsAudited = 0
let tierChecks = 0
const tierHistogram: Record<string, number> = {}

for (const name of names) {
  const answer = ask(name)
  if (!answer) continue
  const facts: any[] = answer.facts ?? []
  // Cross-check the tool's own counter against what it actually printed.
  const printedCandidates = facts.filter((f) => f.candidate === true).length
  // XLNG-014: `candidateFactCount` is the field that must reconcile with the facts printed;
  // `nameOnlyCandidateCount` counts the rows DROPPED for having no call site, so requiring it
  // to be non-zero here was the wrong test (it flagged the defect's symptom, not its shape).
  const declared = typeof answer.candidateFactCount === "number" ? answer.candidateFactCount : null
  if (printedCandidates > 0 && declared === null) {
    findings.push({
      kind: "candidate-contradicts-counter",
      symbol: name,
      detail: `${printedCandidates} printed fact(s) carry candidate:true but the answer publishes no candidateFactCount to reconcile them (nameOnlyCandidateCount=${answer.nameOnlyCandidateCount} counts only the dropped rows)`,
    })
  } else if (declared !== null && declared !== printedCandidates) {
    findings.push({
      kind: "candidate-contradicts-counter",
      symbol: name,
      detail: `candidateFactCount=${declared} but ${printedCandidates} printed fact(s) carry candidate:true`,
    })
  }

  for (const f of facts) {
    factsAudited++
    // TIER vs the store's mechanism, recomputed from the shared table (not the tool's answer).
    const expected = mechanismTier(f.bridgeMechanism ?? null)
    tierHistogram[f.tier] = (tierHistogram[f.tier] ?? 0) + 1
    if (expected !== null) {
      tierChecks++
      if (f.tier !== expected) {
        findings.push({
          kind: "tier-over-claimed",
          symbol: name,
          detail: `bridge ${f.bridgeMechanism} evidences tier "${expected}" but the fact is printed at "${f.tier}" (${f.other?.symbol} in ${f.other?.file})`,
        })
      }
    } else if (f.tier === "structural" || f.tier === "import_based") {
      findings.push({
        kind: "tier-over-claimed",
        symbol: name,
        detail: `bridge ${f.bridgeMechanism} evidences NO mechanism tier, yet the fact is printed at "${f.tier}"`,
      })
    }

    // THE SOURCE BYTES: what is actually at the claimed call site?
    if (typeof f.callSiteLine === "number" && f.self?.file) {
      const abs = path.join(CORPUS, f.self.file)
      let lineText = ""
      try {
        const lines = readFileSync(abs, "utf8").split("\n")
        lineText = (lines[f.callSiteLine - 1] ?? "").trim()
      } catch { lineText = "(file unreadable)" }
      // An inferred fact whose call-site line does not even mention the other symbol's name
      // is not proof of the bridge; record it so the reader sees what the number points at.
      const otherName = String(f.other?.symbol ?? "")
      const mentions = otherName.length > 0 && lineText.includes(otherName)
      if (!mentions && f.tier === "inferred") {
        findings.push({
          kind: "call-site-does-not-mention-target",
          symbol: name,
          detail: `${f.self.file}:${f.callSiteLine} reads "${lineText.slice(0, 80)}" — does not mention "${otherName}"`,
        })
      }
    }
  }
}

console.log(`\nAUDITED ${factsAudited} fact(s) over ${names.length} symbol(s)`)
console.log(`tier histogram: ${JSON.stringify(tierHistogram)}`)
console.log(`mechanism-tier checks: ${tierChecks}`)

// Group findings by kind for a readable report.
const byKind: Record<string, Finding[]> = {}
for (const f of findings) (byKind[f.kind] ??= []).push(f)
console.log("\nFINDINGS BY KIND:")
for (const [kind, list] of Object.entries(byKind)) {
  console.log(`  ${kind}: ${list.length}`)
  for (const f of list.slice(0, 3)) console.log(`      ${f.symbol}: ${f.detail}`)
}

const report = {
  corpus: CORPUS,
  flaggedRows: flagged,
  mechanisms: mechanisms.map(([m, n]) => ({ mechanism: m, rows: Number(n) })),
  symbolsAudited: names.length,
  factsAudited,
  tierHistogram,
  mechanismTierChecks: tierChecks,
  findingsByKind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, v.length])),
  findings,
}
console.log("\n" + JSON.stringify(report, null, 2))

// Only the two HONESTY kinds are failures. A call site that does not mention the target is a
// property of a name-resolution heuristic whose tier already says `inferred` — recorded, not a
// defect, because the tier is the disclosure and it is correct.
const honesty = findings.filter((f) => f.kind === "tier-over-claimed" || f.kind === "candidate-contradicts-counter")
if (honesty.length > 0) {
  console.error(`\nXLNG TIER AUDIT: FAIL (${honesty.length} honesty finding(s))`)
  process.exit(1)
}
console.log("\nXLNG TIER AUDIT: PASS — no tier over-claim; every mechanism-evidenced fact matches its tier")
