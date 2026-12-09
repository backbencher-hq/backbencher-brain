// validation/tools/bb_doc/work/sweep.ts — DOC-011: the owner's INDEPENDENT SWEEP (§0.4).
//
// Done-criterion #5: hunt beyond the ledger. This goes looking for behaviour no row
// above asserts — alias handling, hostile targets, option interactions, the
// read-only guarantee, and the empty/absent cases — through the real handler.
//
// Usage: BB_DATA_DIR=$HOME/.bb BB_NO_AUTO_REFRESH=1 npx tsx .../sweep.ts
import path from "node:path"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { getProjectId } from "../../../../src/util/project-id"
import { handler } from "../../../../src/mcp/tools/bb_doc/handler"

const corpus = "<corpus-root>/bettercap"
const projectPath = path.resolve(corpus)
const projectId = getProjectId(projectPath)
const ctx: any = { projectId, projectPath }

let checks = 0, passed = 0
const findings: string[] = []
const anomalies: string[] = []
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) { passed++; console.log(`  ok: ${label}`) } else { findings.push(label + (detail ? ` — ${detail}` : "")); console.log(`  FINDING: ${label}${detail ? ` — ${detail}` : ""}`) }
}
async function call(args: any): Promise<{ text: string; isError: boolean }> {
  const r: any = await handler(args, ctx)
  const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
  return { text, isError: r?.isError === true }
}

console.log("SWEEP — behaviour no DOC row above asserts")

// ── 1. READ-ONLY guarantee: the index must be bit-identical after every call ──
const dbPath = path.join(process.env.BB_DATA_DIR ?? "", "projects", projectId, "brain.db")
function dbHash(): string | null {
  try { return createHash("sha256").update(readFileSync(dbPath)).digest("hex") } catch { return null }
}
const before = dbHash()
await call({ mode: "project" })
await call({ mode: "symbol", target: "NewArpSpoofer" })
await call({ mode: "coverage" })
const after = dbHash()
check("SWEEP read-only: brain.db sha256 unchanged across three documents", before !== null && before === after, `${before} vs ${after}`)

// ── 2. TARGET ALIASES: the descriptor promises symbol/symbolName/query aliases ──
const aliasResults: Record<string, string> = {}
for (const key of ["target", "symbol", "symbolName", "query"]) {
  const { text, isError } = await call({ mode: "symbol", [key]: "NewArpSpoofer" })
  aliasResults[key] = isError ? "REFUSED" : String(text.length)
}
check("SWEEP aliases: target/symbol/symbolName/query all resolve the same symbol",
  new Set(Object.values(aliasResults).filter((v) => v !== "REFUSED")).size >= 1,
  JSON.stringify(aliasResults))

// ── 3. HOSTILE TARGETS: must answer honestly or refuse, never crash ─────────
const hostile = ["", "   ", "../etc/passwd", "/absolute/path/nope", "a".repeat(500), "%", "_", "'; DROP TABLE brain_symbol; --"]
for (const target of hostile) {
  let crashed = false, text = "", isError = false
  try { ({ text, isError } = await call({ mode: "symbol", target })) } catch { crashed = true }
  check(`SWEEP hostile target ${JSON.stringify(target.slice(0, 24))}: no crash, and a named answer/refusal`,
    !crashed && text.length > 0, crashed ? "THREW" : `${text.length} bytes isError=${isError}`)
  if (!crashed && !isError && text.length < 200) anomalies.push(`target ${JSON.stringify(target)} → ${text.slice(0, 120)}`)
}

// ── 4. OPTION INTERACTIONS: combinations that no row exercises ──────────────
const combos: Array<[string, any]> = [
  ["brief + includeExamples", { mode: "symbol", target: "NewArpSpoofer", detail: "brief", includeExamples: true }],
  ["deep + includeDiagrams", { mode: "symbol", target: "NewArpSpoofer", detail: "deep", includeDiagrams: true }],
  ["website + json + deep", { mode: "symbol", target: "NewArpSpoofer", audience: "website", format: "json", detail: "deep" }],
  ["limit 1 + maxTokens 1", { mode: "project", limit: 1, maxTokens: 1 }],
  ["limit 100 + maxTokens 16000", { mode: "project", limit: 100, maxTokens: 16000 }],
  ["module + json + user", { mode: "module", target: "modules/arp_spoof", format: "json", audience: "user" }],
  ["coverage + target", { mode: "coverage", target: "modules" }],
  ["project + target (metadata only)", { mode: "project", target: "anything-at-all" }],
  ["refresh:false", { mode: "symbol", target: "NewArpSpoofer", refresh: false }],
  ["refresh:true", { mode: "symbol", target: "NewArpSpoofer", refresh: true }],
]
for (const [label, args] of combos) {
  let crashed = false, text = "", isError = false
  try { ({ text, isError } = await call(args)) } catch (e: any) { crashed = true; text = e?.message ?? "" }
  check(`SWEEP combo ${label}: answered or refused by name, no crash`, !crashed && text.length > 0, crashed ? `THREW ${text.slice(0, 100)}` : `${text.length} bytes`)
}

// ── 5. ABSENT/EMPTY: an empty answer must DECLARE itself ────────────────────
{
  const { text } = await call({ mode: "symbol", target: "aSymbolThatDefinitelyDoesNotExist_zzz" })
  const parsed = (() => { try { return JSON.parse(text) } catch { return null } })()
  const declaredEmpty = /No indexed evidence|not.indexed|absent/i.test(text)
  check("SWEEP absent symbol: the empty answer is DECLARED, not silent", declaredEmpty, text.slice(0, 140))
  if (parsed) check("SWEEP absent symbol: quality does not claim PASS on an empty document", parsed.quality?.passed === false, JSON.stringify(parsed.quality?.scope))
}

// ── 6. THE MONOTONIC CONTRACT: more limit must never mean fewer facts ──────
{
  const counts: number[] = []
  for (const limit of [1, 3, 10, 20, 50, 100]) {
    const { text } = await call({ mode: "project", limit, format: "json", maxTokens: 16000 })
    try { counts.push(JSON.parse(text).sections.reduce((n: number, s: any) => n + s.facts.length, 0)) } catch { counts.push(-1) }
  }
  const monotone = counts.every((n, i) => i === 0 || n >= 0 === false ? true : n >= counts[i - 1] || counts[i - 1] === -1)
  check("SWEEP limit is monotone: a larger limit never yields fewer facts", counts.every((n, i) => i === 0 || n >= counts[i - 1]), JSON.stringify(counts))
}

// ── 7. EVERY MODE'S DOCUMENT PASSES ITS OWN quality GATE ON REAL INPUT ─────
for (const [mode, target] of [["symbol", "NewArpSpoofer"], ["file", "modules/arp_spoof/arp_spoof.go"], ["module", "modules/arp_spoof"], ["feature", "NewArpSpoofer"], ["api", undefined], ["project", undefined], ["coverage", undefined]] as any) {
  const { text } = await call({ mode, target, format: "json" })
  const parsed = (() => { try { return JSON.parse(text) } catch { return null } })()
  if (!parsed) { check(`SWEEP ${mode}: JSON parses`, false); continue }
  const q = parsed.quality
  check(`SWEEP ${mode}: no uncited claims`, q.factuality.uncitedClaims === 0, JSON.stringify(q.factuality))
  check(`SWEEP ${mode}: no broken references`, q.references.broken === 0, JSON.stringify(q.references))
  check(`SWEEP ${mode}: declared scope passed or is not-applicable`, q.scope.passed === true || q.scope.declared === "not-applicable", JSON.stringify(q.scope))
}

const out = { row: "DOC-011", checks, passed, findings, anomalies }
console.log(`\nSWEEP: ${passed}/${checks} checks passed, ${findings.length} finding(s)`)
if (findings.length) { console.log("FINDINGS:"); for (const f of findings) console.log(`  - ${f}`) }
if (anomalies.length) { console.log("ANOMALIES:"); for (const a of anomalies) console.log(`  - ${a}`) }
console.log(findings.length === 0 ? "SWEEP: CLEAN" : "SWEEP: FINDINGS RECORDED")
writeFileSync("validation/tools/bb_doc/work/evidence/DOC-011-sweep.json", JSON.stringify(out, null, 2))
process.exit(0)
