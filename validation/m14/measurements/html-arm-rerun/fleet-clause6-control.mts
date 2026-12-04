/**
 * FLEET CONTROL — can ANY lane satisfy clause 6 today, read the way the GATE reads?
 *
 * ★ WHY THIS FILE EXISTS AND WHY ITS FIRST VERSION WAS WRONG. The first version of this probe read
 * `cr[kind]` — BARE keys only — and returned "0 of 50 lanes satisfy clause 6, average 0.12 of 14
 * kinds present". That result was an ARTIFACT OF MY OWN KEY SPACE, not a fact about the fleet:
 * javascript carries its 8 kinds under `kind_…` prefixed keys and 0 bare, so `cr["calls"]` was
 * undefined for a lane whose declaration is correct. That is EXACTLY the defect clause 6's own
 * comment records ("`rulings[kind]` alone matched ONLY html's shape") — I reproduced it while
 * probing for it, which is why this file now reads BOTH spellings the way `clause6Check` does.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs"
import { join } from "node:path"

const ALL = ["calls", "uses", "contains", "imports", "references", "exports", "extends", "implements",
  "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of"]
const base = "validation/m14/instruments"

const rulingCount = (r: any): number => {
  if (!r || typeof r !== "object") return 0
  const n = typeof r.count === "number" ? r.count : typeof r.edges === "number" ? r.edges : 0
  return n > 0 ? n : 0
}

/** THE GATE'S OWN TWO-SPELLING READ (incoming-gate.ts:3629-3646), copied rather than one spelling. */
function readRuling(rulings: Record<string, any>, kind: string): any {
  const bare = rulings[kind]
  const prefixed = Object.entries(rulings).filter(([k, v]) => k.startsWith(kind + "_") && v && typeof v === "object")
  if (bare && typeof bare === "object") return bare
  return prefixed.reduce<any>((acc, [, v]) => {
    if (!acc) return v
    return { ...acc, count: rulingCount(acc) + rulingCount(v) }
  }, undefined)
}

const rows: Array<{ lane: string; produced: number; zeroStated: number; absent: number; spelled: string }> = []
for (const lane of readdirSync(base).sort()) {
  const p = join(base, lane, "incoming-declaration.json")
  if (!existsSync(p)) continue
  let d: any
  try { d = JSON.parse(readFileSync(p, "utf8")) } catch { continue }
  const cr = d?.causeRulings
  if (!cr || typeof cr !== "object") continue
  let produced = 0, zeroStated = 0, absent = 0, bareN = 0, prefN = 0
  for (const kind of ALL) {
    const bare = cr[kind]
    if (bare && typeof bare === "object") bareN++
    prefN += Object.keys(cr).filter((k) => k.startsWith(kind + "_")).length
    const r = readRuling(cr, kind)
    if (!r) { absent++; continue }
    if (rulingCount(r) > 0) { produced++; continue }
    // zero edges: did the lane state WHICH zero, and does it claim produced?
    const ex = r.expressibility
    if (ex && ex.verdict === "notExpressible") zeroStated++
    else if (ex && ex.verdict === "produced") zeroStated++   // says produced, carries no count
    else absent++
  }
  rows.push({ lane, produced, zeroStated, absent, spelled: `bare ${bareN} · prefixed ${prefN}` })
}

rows.sort((a, b) => b.produced - a.produced || b.zeroStated - a.zeroStated)
console.log(`fleet declarations: ${rows.length}`)
console.log(`${"lane".padEnd(22)} ${"produced".padStart(8)} ${"zero-claimed".padStart(12)} ${"absent".padStart(6)}  spellings`)
for (const r of rows.slice(0, 12)) {
  console.log(`${r.lane.padEnd(22)} ${String(r.produced).padStart(8)} ${String(r.zeroStated).padStart(12)} ${String(r.absent).padStart(6)}  ${r.spelled}`)
}
const sat = rows.filter((r) => r.produced === ALL.length)
console.log(`\nlanes satisfying clause 6 (all 14 with count>0): ${sat.length} of ${rows.length}`)
const anyCounted = rows.filter((r) => r.produced > 0)
console.log(`lanes carrying AT LEAST ONE counted kind: ${anyCounted.length} of ${rows.length}`)
const maxP = rows[0]
console.log(`the fleet's best lane: ${maxP.lane} — ${maxP.produced} of 14 counted, ${maxP.absent} absent`)
