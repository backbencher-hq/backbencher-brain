// PATT-021: combine the two independent oracles into ONE rate, and draw the seeded
// hand-audit sample from it.
//
// Two oracles were built independently:
//   O1 (classify-go2)      - is the bare NAME used somewhere that is not a declaration,
//                            a comment, or a string literal? Unique-name mentions are
//                            decisive; ambiguous ones need a call/type shape.
//   O2 (interface-audit)   - is a reported-dead METHOD actually dispatched through an
//                            interface the project declares, with the receiver type fed
//                            into that interface?
//
// A finding is a PROVEN false orphan when O1 says PROVEN_USED, or when O2 says
// LIVE_VIA_INTERFACE. Each is airtight on its own logic; the union is therefore a LOWER
// BOUND on the false-orphan count, which is the safe direction for a tool that asks a
// human to delete code.
import { readFileSync, writeFileSync } from "node:fs"

const WS = "<corpus-root>/mcp/backbencher-brain"
const OUT = `${WS}/validation/tools/bb_patterns/work/patt021`

const o1 = JSON.parse(readFileSync(`${OUT}/classify-go2.json`, "utf8"))
const o2 = JSON.parse(readFileSync(`${OUT}/interface-audit.json`, "utf8"))

const key = (r: any) => `${r.rule}|${r.file}|${r.line}`
const i2 = new Map<string, any>()
for (const r of o2.rows) i2.set(key(r), r)

const rows = o1.rows.map((r: any) => {
  const b = i2.get(key(r))
  const provenByName = r.band === "PROVEN_USED"
  const provenByIface = b?.verdict === "LIVE_VIA_INTERFACE"
  const likelyByName = r.band === "LIKELY_USED"
  const calledByMethod = b?.verdict === "METHOD_CALLED"
  let verdict: string
  if (provenByName || provenByIface) verdict = "PROVEN_FALSE_ORPHAN"
  else if (likelyByName || calledByMethod) verdict = "LIKELY_FALSE_ORPHAN"
  else verdict = "NO_EVIDENCE"
  return { ...r, o2: b?.verdict ?? null, interfaces: b?.interfaces ?? [], receiver: b?.recv ?? null, verdict }
})

const tally: Record<string, number> = {}
const byRule: Record<string, Record<string, number>> = {}
for (const r of rows) {
  tally[r.verdict] = (tally[r.verdict] ?? 0) + 1
  byRule[r.rule] ??= {}
  byRule[r.rule][r.verdict] = (byRule[r.rule][r.verdict] ?? 0) + 1
}
writeFileSync(`${OUT}/verdicts.json`, JSON.stringify({ tally, byRule, rows }, null, 1))

// Wilson score interval
function wilson(k: number, n: number, z = 1.96) {
  const p = k / n
  const d = 1 + (z * z) / n
  const c = p + (z * z) / (2 * n)
  const s = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (c - s) / d), Math.min(1, (c + s) / d)]
}

console.log("=== combined verdicts (whole go population) ===")
console.log(JSON.stringify(tally, null, 2))
console.log("\n=== by rule ===")
for (const [rule, t] of Object.entries(byRule)) console.log(rule, JSON.stringify(t))
for (const [rule, t] of Object.entries(byRule)) {
  const n = Object.values(t).reduce((a, b) => a + b, 0)
  const k = t["PROVEN_FALSE_ORPHAN"] ?? 0
  const [lo, hi] = wilson(k, n)
  console.log(`\n${rule}: PROVEN false-orphan ${k}/${n} = ${(k / n * 100).toFixed(1)}% (Wilson 95% ${(lo * 100).toFixed(1)}-${(hi * 100).toFixed(1)}%)`)
  console.log(`         + likely  = ${(((k + (t["LIKELY_FALSE_ORPHAN"] ?? 0)) / n) * 100).toFixed(1)}%`)
}

// ---- seeded hand-audit sample ------------------------------------------------
const N = Number(process.argv[2] ?? 40)
const SEED = Number(process.argv[3] ?? 20261210)
function mulberry32(a: number) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rnd = mulberry32(SEED)
const idx = rows.map((_: any, i: number) => i)
for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]] }
const sample = idx.slice(0, N).map((i: number) => ({ rank: i, ...rows[i] }))
writeFileSync(`${OUT}/hand-sample.json`, JSON.stringify({ seed: SEED, n: N, population: rows.length, sample }, null, 1))
console.log(`\n=== seeded hand-audit sample: seed=${SEED} n=${N} of ${rows.length} ===`)
for (const [k, s] of sample.entries()) {
  console.log(`${k + 1}. ${s.rule} ${s.sym ?? "(" + s.file + ")"} @${s.file}:${s.line} conf=${s.conf} oracle=${s.verdict}`)
  console.log(`     o2=${s.o2} recv=${s.receiver ?? "-"} ifaces=${JSON.stringify(s.interfaces)}`)
  for (const e of (s.examples ?? []).slice(0, 2)) console.log(`     -> ${e.file}:${e.line} | ${String(e.code).slice(0, 110)}`)
}
