// NON-CIRCULAR precision check: does the symbol bb_impact reports as a dependent
// actually appear in the SOURCE at the call site it names?
//
// The ground-truth walk agrees with the tool by construction (both are BFS over
// the same rows), so agreement there proves the walk is forwarded faithfully and
// proves nothing about whether the ROW is real. This reads the file from disk at
// the reported line and looks for the root's name in that line (or, for a
// multi-line call, within a small window). A miss here is the false positive an
// agent would act on.
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"

const ROOT = join(import.meta.dirname, "../../../../..")
const CORPUS = "<corpus-root>/bettercap"
const OUT = join(ROOT, "validation/tools/bb_impact/work/sweep/callsite-precision.json")

const SYMBOLS = ["NewBoolParameter", "NewArpSpoofer", "createMockLAN", "NewWiFi", "get", "String", "New", "parse", "NewRestAPI", "NewSessionModule"]

const fileCache = new Map<string, string[]>()
function lines(file: string): string[] | null {
  const cached = fileCache.get(file)
  if (cached) return cached
  const abs = join(CORPUS, file)
  if (!existsSync(abs)) return null
  const body = readFileSync(abs, "utf8").split("\n")
  fileCache.set(file, body)
  return body
}

type Row = {
  symbol: string
  dependent: string
  file: string
  line: number
  via: string
  found: boolean
  window: number
  depth: number
  // The ONE symbol the row's `callSite` proves a call to. For a depth-0 row that
  // IS the root; for a deeper row it is the walk node the row was expanded from,
  // decoded below from the stored relationship id.
  provesCallTo: string | null
}

// A stored relationship id is
//   <project>:rel:<sourceSymbolId>:<targetName>:<kind>:<line>
// where <sourceSymbolId> itself contains colons. The target NAME is the
// second-from-last segment when the last one is the line number.
function targetNameFromRowId(rowId: string | undefined): string | null {
  if (!rowId) return null
  const parts = rowId.split(":")
  if (parts.length < 4) return null
  // trailing "<kind>:<line>" then "<targetName>"
  return parts[parts.length - 3] ?? null
}

const rows: Row[] = []
for (const symbol of SYMBOLS) {
  let payload: any
  try {
    payload = JSON.parse(
      execFileSync("node", ["bin/bb", "tool", "bb_impact", "--dir", CORPUS, "--args", JSON.stringify({ symbol })].map(String) as any, {
        cwd: ROOT,
        env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" },
        maxBuffer: 64 * 1024 * 1024,
        encoding: "utf8",
      }),
    )
  } catch {
    continue
  }
  if (payload?.isError || !payload?.data?.impact) continue
  const rootName = payload.data.root?.name ?? symbol
  for (const d of payload.data.impact) {
    const cs = d.callSite
    if (!cs || cs.kind !== "call-site" || typeof cs.line !== "number") continue
    // What the row's call site can PROVE differs by depth, and conflating the two
    // produced a false defect report on the first run of this probe:
    //   depth 0 — the dependent calls the ROOT, so the root's name must be in the
    //             reported line (verified below).
    //   depth >0 — the dependent calls an INTERMEDIATE symbol, and the reported
    //             line is where it calls THAT. Checking for the root's name there
    //             tested an assertion the tool never made: measured 181 "misses",
    //             every one a real call to an intermediate.
    const provesCallTo = d.depth === 0 ? rootName : targetNameFromRowId(d.rowId)
    const body = lines(cs.file)
    if (!body || !provesCallTo) continue
    // A call may be wrapped across a few lines; search from the reported line
    // back one and forward two, which covers every wrapped form measured here.
    let found = false
    let window = 0
    for (let delta = -1; delta <= 2 && !found; delta++) {
      const idx = cs.line - 1 + delta
      if (idx < 0 || idx >= body.length) continue
      if (body[idx]!.includes(provesCallTo)) {
        found = true
        window = delta
      }
    }
    rows.push({ symbol, dependent: d.name, file: cs.file, line: cs.line, via: d.via, found, window, depth: d.depth, provesCallTo })
  }
}

const direct = rows.filter((r) => r.depth === 0)

const missed = rows.filter((r) => !r.found)
const directMissed = direct.filter((r) => !r.found)
const exactLine = rows.filter((r) => r.found && r.window === 0).length
const report = (label: string, set: Row[]) => {
  const wrong = set.filter((r) => !r.found)
  console.log(`${label}: checked ${set.length}, on-line ${set.filter((r) => r.found && r.window === 0).length}, within -1/+2 ${set.length - wrong.length}, MISSING ${wrong.length}`)
  for (const m of wrong.slice(0, 10)) console.log(`    MISS ${m.symbol} -> ${m.dependent} at ${m.file}:${m.line} (expects a call to ${m.provesCallTo})`)
}
console.log(`checked ${rows.length} reported call sites across ${SYMBOLS.length} roots (on-line ${exactLine})`)
report("depth 0 (row MUST show a call to the ROOT)", direct)
report("depth >0 (row must show a call to the intermediate)", rows.filter((r) => r.depth > 0))
writeFileSync(
  OUT,
  JSON.stringify(
    {
      corpus: CORPUS,
      project: "4c7590f1cba319aac298a50453c0ec440f2dc857",
      roots: SYMBOLS,
      total: rows.length,
      exactLine,
      withinWindow: rows.length - missed.length,
      missed: missed.length,
      depthZero: { checked: direct.length, missed: directMissed.length },
      depthPositive: { checked: rows.length - direct.length, missed: missed.length - directMissed.length },
      rows,
    },
    null,
    2,
  ),
)
console.log(`\nwrote ${OUT}`)
