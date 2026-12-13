// ─────────────────────────────────────────────────────────────────────────────────────────────
// SATURATION CHECK — is a store-free census number QUOTABLE, or is it a sampling artifact?
//
// ## The defect this exists for, measured
//
// The resolution census runs over a WINDOW of a corpus. Quoting its rate without asking whether the
// window had seen enough of the corpus produced this:
//
//   php @ 60 files   SUBSTANTIVE fixable 13.4%
//   php @200 files   SUBSTANTIVE fixable 24.3%
//   php @400 files   SUBSTANTIVE fixable 26.8%
//
// The 60-file number is not "PHP resolves badly"; it is "60 files had not yet seen the declarations
// those names refer to". The metric nearly DOUBLED with more input. Meanwhile the lanes reported
// alongside it were stable:
//
//   lua      @40 57.0%  @120 55.9%  @300 55.9%   (corpus exhausted at 120)
//   erlang   @60 38.5%  @200 40.0%
//   graphql  @60 99.7%  @150 97.6%
//
// A rate that moves with the sample size is a rate about the SAMPLE. So the rule is mechanical rather
// than remembered: run the census at increasing windows and only a rate whose last two readings agree
// within a tolerance may be quoted — everything else is reported as UNSATURATED with both readings.
//
// ## Usage
//
//   npx tsx validation/second-lanes/instrument/saturation.ts <language> <corpusDir> [tolerance]
//
// Default windows: 60, 150, 300 (the corpus may exhaust early; that is reported, not hidden).
// Exit 0 = saturated (last two rates agree within tolerance) · 1 = UNSATURATED
// ─────────────────────────────────────────────────────────────────────────────────────────────
import { execFileSync } from "node:child_process"

const lang = process.argv[2]!
const corpus = process.argv[3]!
// positional args only — the --windows= flag must not be read as a tolerance
const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const tol = Number(positional[2] ?? 2) // percentage points
if (!lang || !corpus) { console.error("usage: saturation.ts <language> <corpusDir> [tolerance]"); process.exit(2) }

// WINDOWS are configurable because a large corpus cannot saturate at 300: julia moved 46.2 -> 48.8 -> 56.5
// across 60/150/300 and was still climbing, which is the census telling you the window is too small to
// quote. Hardcoding the ladder would have made "UNSATURATED" a permanent verdict rather than an
// instruction to look wider. Pass `--windows=300,600,1200`.
const winArg = process.argv.find((a) => a.startsWith("--windows="))
const WINDOWS = winArg
  ? winArg.slice("--windows=".length).split(",").map(Number).filter((n) => Number.isFinite(n) && n > 0)
  : [60, 150, 300]
type Reading = { window: number; edges: number; substantive: number; rate: number }
const readings: Reading[] = []

for (const w of WINDOWS) {
  let out = ""
  try {
    out = execFileSync(
      "npx",
      ["tsx", "validation/second-lanes/instrument/resolution-census.ts", lang, corpus, String(w)],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    )
  } catch (e: any) {
    out = String(e?.stdout ?? "")
    if (!out) { console.error(`window ${w}: the census produced no output`); continue }
  }
  const edges = Number(/emitted edges (\d+)/.exec(out)?.[1] ?? NaN)
  const sub = /SUBSTANTIVE\s+fixable lower bound: ([\d.]+)% of (\d+)/.exec(out)
  const rate = sub ? Number(sub[1]) : NaN
  const substantive = sub ? Number(sub[2]) : NaN
  if (Number.isFinite(edges) && Number.isFinite(rate)) readings.push({ window: w, edges, substantive, rate })
}

if (readings.length < 2) {
  console.log(`${lang}: UNMEASURED — fewer than two windows produced a reading`)
  process.exit(1)
}

for (const r of readings) {
  console.log(`  ${lang} @${String(r.window).padStart(4)} files · substantive ${r.substantive} · fixable ${r.rate}%`)
}

const a = readings[readings.length - 2]!
const b = readings[readings.length - 1]!
const delta = Math.abs(b.rate - a.rate)
const sameEdges = b.substantive === a.substantive
const saturated = sameEdges || delta <= tol

console.log("")
if (saturated) {
  const why = sameEdges ? "corpus exhausted (identical population at both windows)" : `last two readings agree within ${tol}pt`
  console.log(`${lang}: SATURATED — ${b.rate}% is quotable (${why})`)
  process.exit(0)
}
console.log(
  `${lang}: UNSATURATED — ${a.rate}% @${a.window} vs ${b.rate}% @${b.window} (${delta.toFixed(1)}pt apart).\n` +
    `  The rate moves with the sample size, so it describes the WINDOW, not the language.\n` +
    `  Quote neither; widen the window until two readings agree.`,
)
process.exit(1)
