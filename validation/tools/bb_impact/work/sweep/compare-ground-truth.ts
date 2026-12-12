// Ground-truth comparison: bb_impact's answer vs an independent SQL walk.
//
// For each root it records:
//   toolDirect / truthDirect       — depth-0 dependent count
//   toolTotal  / truthTotal        — the full transitive set size
//   shownNotInTruth                — shown rows that are NOT dependents (false positives)
//   truthNotShown                  — dependents the answer does not show
//   explainedByTruncation          — is `truthNotShown` covered by a declared bound?
//
// A `shownNotInTruth` row is a defect (the tool invented a dependent). A
// `truthNotShown` row with no declared truncation is the dangerous direction:
// a missed dependent that the answer does not say it missed.
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { walk, idsForName, db } from "./ground-truth"
import { join } from "node:path"

const ROOT = join(import.meta.dirname, "../../../../..")
const DB = ".bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db"
const OUT = join(ROOT, "validation/tools/bb_impact/work/sweep/ground-truth-cmp.json")

const SYMBOLS = [
  "NewBoolParameter", "NewArpSpoofer", "createMockLAN", "NewSession", "NewWiFi",
  "Set", "Run", "get", "String", "New", "Stringer", "Write", "Read",
  "formatAmount", "parse", "main", "init", "handleRequest",
]

type Result = {
  symbol: string
  copies: number
  rootId: string | null
  toolDirect: number | null
  truthDirect: number | null
  toolTotal: number | null
  truthTotal: number | null
  toolShown: number | null
  shown: number
  shownNotInTruth: string[]
  truthNotShownIds: string[]
  declared: { truncated: boolean | null; reason: string | null; totalCountIfKnown: number | null }
  toolMs: number
}

function callTool(symbol: string): any {
  const t0 = Date.now()
  const raw = execFileSync(
    "node",
    ["bin/bb", "tool", "bb_impact", "--dir", "<corpus-root>/bettercap", "--args", JSON.stringify({ symbol })],
    {
      cwd: ROOT,
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" },
      maxBuffer: 64 * 1024 * 1024,
      encoding: "utf8",
    },
  )
  const parsed = JSON.parse(raw)
  return { parsed, ms: Date.now() - t0 }
}

const results: Result[] = []
for (const symbol of SYMBOLS) {
  const copies = idsForName(symbol)
  if (copies.length === 0) {
    results.push({
      symbol, copies: 0, rootId: null, toolDirect: null, truthDirect: null, toolTotal: null,
      truthTotal: null, toolShown: null, shown: 0, shownNotInTruth: [], truthNotShownIds: [],
      declared: { truncated: null, reason: null, totalCountIfKnown: null }, toolMs: 0,
    })
    continue
  }
  let payload: any
  let ms = 0
  try {
    const r = callTool(symbol)
    payload = r.parsed
    ms = r.ms
  } catch (e: any) {
    console.log(`${symbol}: TOOL ERROR ${String(e.message).slice(0, 120)}`)
    continue
  }
  if (payload?.isError || !payload?.data?.root) {
    console.log(`${symbol}: tool declared error: ${JSON.stringify(payload?.content?.[0]?.text ?? payload).slice(0, 160)}`)
    continue
  }
  const rootId: string = payload.data.root.id
  const truth = walk(rootId)
  const truthSet = new Set(truth.dependents)
  const shownIds: string[] = (payload.data.impact ?? []).map((d: any) => d.id)
  const shownNotInTruth = shownIds.filter((id) => !truthSet.has(id))
  const shownSet = new Set(shownIds)
  const truthNotShownIds = truth.dependents.filter((id) => !shownSet.has(id))
  results.push({
    symbol,
    copies: copies.length,
    rootId,
    toolDirect: payload.summary.directCount,
    truthDirect: truth.direct,
    toolTotal: payload.summary.totalCountIfKnown,
    truthTotal: truth.dependents.length,
    toolShown: payload.summary.shownCount,
    shown: shownIds.length,
    shownNotInTruth,
    truthNotShownIds,
    declared: {
      truncated: payload.summary.truncated,
      reason: payload.summary.truncationReason,
      totalCountIfKnown: payload.summary.totalCountIfKnown,
    },
    toolMs: ms,
  })
  console.log(
    `${symbol.padEnd(18)} copies=${String(copies.length).padStart(3)} shown=${String(shownIds.length).padStart(3)} ` +
      `direct ${String(payload.summary.directCount).padStart(4)}/${String(truth.direct).padStart(4)} ` +
      `total ${String(payload.summary.totalCountIfKnown).padStart(4)}/${String(truth.dependents.length).padStart(4)} ` +
      `FP=${shownNotInTruth.length} missing=${truthNotShownIds.length} truncated=${payload.summary.truncated} ${ms}ms`,
  )
}

writeFileSync(OUT, JSON.stringify({ db: DB, project: "4c7590f1cba319aac298a50453c0ec440f2dc857", corpus: "<corpus-root>/bettercap", results }, null, 2))
console.log(`\nwrote ${OUT}`)
db.close()
