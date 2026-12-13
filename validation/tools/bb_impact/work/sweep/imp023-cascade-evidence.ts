// IMP-023: owner-cascade and per-row evidence, measured against source.
//
// 1. A class whose METHOD is the real entry point: does impact reach the class's
//    users, and is a member row ever reported as if the OWNER itself were called?
// 2. Every dependent carries a tier, a bridge and a position. Spot-check several
//    against the corpus: does the named row actually call/instantiate/extend the
//    target it claims?
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { readFileSync, existsSync, writeFileSync } from "node:fs"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
function call(symbol: string): any {
  return JSON.parse(
    execFileSync("node", ["bin/bb", "tool", "bb_impact", "--dir", CORPUS, "--args", JSON.stringify({ symbol })], {
      cwd: ROOT,
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" },
      maxBuffer: 64 * 1024 * 1024,
      encoding: "utf8",
    }),
  )
}

// ── 1. owner cascade ─────────────────────────────────────────────────────────
console.log("── OWNER CASCADE ──")
const cascadeRows: any[] = []
for (const symbol of ["NewBoolParameter", "NewWiFi", "Run", "Start"]) {
  const p = call(symbol)
  if (p?.isError) { console.log(`  ${symbol}: refused`); continue }
  const c = p.summary.cascade
  const byVia: Record<string, number> = {}
  for (const d of p.data.impact) byVia[d.via] = (byVia[d.via] ?? 0) + 1
  // A member row must name the MEMBER it came through, not claim the owner was called.
  const memberRows = p.data.impact.filter((d: any) => d.via === "member" || d.via === "range-folded")
  const unlabelled = memberRows.filter((d: any) => !d.viaMember)
  cascadeRows.push({ symbol, cascade: c, byVia, memberRows: memberRows.length, unlabelledMemberRows: unlabelled.length })
  console.log(
    `  ${symbol.padEnd(16)} cascade=${JSON.stringify(c)} byVia=${JSON.stringify(byVia)} ` +
      `memberRows=${memberRows.length} unlabelled=${unlabelled.length} rangeFolded=${c?.rangeFolded ?? 0}`,
  )
  for (const m of memberRows.slice(0, 3)) console.log(`     member row: ${m.name} via=${m.via} viaMember=${JSON.stringify(m.viaMember)}`)
}

// ── 2. per-row evidence against source ──────────────────────────────────────
console.log("\n── PER-ROW EVIDENCE (tier / bridge / position) ──")
const evRows: any[] = []
let checked = 0
let positionVerified = 0
const kindMismatch: string[] = []
for (const symbol of ["NewBoolParameter", "createMockLAN", "NewArpSpoofer", "parse"]) {
  const p = call(symbol)
  if (p?.isError) continue
  for (const d of p.data.impact) {
    if (d.depth !== 0 || !d.callSite || d.callSite.kind !== "call-site") continue
    const abs = join(CORPUS, d.callSite.file)
    if (!existsSync(abs)) continue
    const line = readFileSync(abs, "utf8").split("\n")[d.callSite.line - 1] ?? ""
    checked++
    // The reported position must be a real line, and the row's own target name
    // must appear on it (this is the depth-0 claim: this symbol calls the root).
    const rootName = p.data.root.name
    if (line.includes(rootName)) positionVerified++
    // The declared relationship kind must actually be plausible at the site.
    if (d.relationshipType === "instantiates" && !line.includes("new ") && !line.includes("New") && !line.includes("&")) {
      if (kindMismatch.length < 5) kindMismatch.push(`${symbol}->${d.name} ${d.callSite.file}:${d.callSite.line} kind=${d.relationshipType} line=${line.trim().slice(0, 70)}`)
    }
    if (evRows.length < 6) {
      evRows.push({
        symbol, dependent: d.name, file: d.callSite.file, line: d.callSite.line,
        relationshipType: d.relationshipType, tier: d.tier, bridge: d.bridgeMechanism,
        confidence: d.confidence, isCrossLanguage: d.isCrossLanguage,
        sourceLine: line.trim().slice(0, 80),
      })
    }
  }
}
console.log(`  depth-0 call sites checked: ${checked}, name present at reported line: ${positionVerified}`)
for (const e of evRows) console.log(`  ${e.symbol} -> ${e.dependent} @ ${e.file}:${e.line} [${e.relationshipType} tier=${e.tier} bridge=${JSON.stringify(e.bridge)} conf=${e.confidence}] :: ${e.sourceLine}`)
if (kindMismatch.length) { console.log("  POSSIBLE KIND MISMATCH:"); for (const k of kindMismatch) console.log("    " + k) }
else console.log("  no obvious instantiates/calls kind mismatch on the sampled rows")

writeFileSync(join(ROOT, "validation/tools/bb_impact/evidence/IMP-023-cascade-evidence.json"),
  JSON.stringify({ corpus: CORPUS, cascade: cascadeRows, evidence: { checked, positionVerified, kindMismatch, samples: evRows } }, null, 2))
console.log("\nwrote validation/tools/bb_impact/evidence/IMP-023-cascade-evidence.json")
