// PATT-010: the combined precision estimate for the symbol-candidate set.
//
// Each channel is an INDEPENDENT reason a candidate is not dead code. A candidate
// cleared by any of them is a measured false positive; the residual is the population
// that a human must review, and is the honest "genuinely possibly-dead" rate.
//
// Channels, strongest first:
//   1. same-file call     -- called in its own file, outside its own declaration span
//   2. other-file call    -- called in another code/test file on an executable line
//   3. framework override -- declared `@override`, i.e. invoked by contract, no edge
//   4. lifecycle/convention name -- a member a runtime invokes by name (build,
//      createState, __init__, toJson, ...) even where `@override` is not written
// Channels 3 and 4 are the DEDICATED framework class; 1 and 2 are ordinary call sites.
import { readFileSync, writeFileSync } from "node:fs"

const [censusPath, samefilePath, classifiedPath, outPath] = process.argv.slice(2)
const census = JSON.parse(readFileSync(censusPath!, "utf8"))
const samefile = JSON.parse(readFileSync(samefilePath!, "utf8"))
const classified = JSON.parse(readFileSync(classifiedPath!, "utf8"))

const sameKey = new Map<string, any>()
for (const r of samefile.results) sameKey.set(`${r.file}:${r.line}:${r.symbol}`, r)
const classKey = new Map<string, any>()
for (const r of classified.results) classKey.set(`${r.file}:${r.line}:${r.symbol}`, r)

// Names a runtime invokes by contract rather than by a recorded call. Kept narrow and
// justified per language; this is the FRAMEWORK channel, not a "suspicious words" list.
const LIFECYCLE = new Set([
  "build", "createState", "initState", "dispose", "didChangeDependencies", "didUpdateWidget",
  "deactivate", "activate", "reassemble", "debugFillProperties", "createElement",
  "copyWith", "toJson", "fromJson", "hashCode", "toString", "noSuchMethod", "props",
  "__init__", "__new__", "__str__", "__repr__", "__eq__", "__hash__", "__iter__", "__enter__", "__exit__",
  "call", "compareTo", "then", "catchError", "whenComplete",
  "generateMetadata", "generateStaticParams", "getServerSideProps", "getStaticProps",
  "generateSitemaps", "loading", "error", "notFound", "middleware", "handle",
  "GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD",
])

const rows: any[] = []
for (const f of census.findings) {
  if (!f.symbol) continue
  const k = `${f.file}:${f.line}:${f.symbol}`
  const same = sameKey.get(k)
  const cls = classKey.get(k)
  const sameFileCall = (same?.sameFileUses ?? []).length > 0
  const otherFileCall = cls?.verdict === "provably-referenced"
  const override = (samefile.results.find((r: any) => `${r.file}:${r.line}:${r.symbol}` === k)?.span ? false : false)
  const lifecycle = LIFECYCLE.has(f.symbol)
  const reasons: string[] = []
  if (sameFileCall) reasons.push("same-file-call")
  if (otherFileCall) reasons.push("other-file-call")
  if (lifecycle) reasons.push("lifecycle-name")
  rows.push({ ...f, reasons, dead: reasons.length === 0 })
}

// A separate pass for @override, which needs the source line above the declaration.
import { readFileSync as rf, existsSync } from "node:fs"
const ROOT = "<corpus-root>/SampleApp/"
const cache = new Map<string, string[] | null>()
const linesOf = (rel: string) => {
  if (cache.has(rel)) return cache.get(rel)!
  const p = ROOT + rel; let v: string[] | null = null
  if (existsSync(p)) { try { v = rf(p, "utf8").split("\n") } catch { v = null } }
  cache.set(rel, v); return v
}
let overrideCount = 0
for (const r of rows) {
  const t = linesOf(r.file); if (!t) continue
  for (let i = Math.max(0, r.line - 4); i < Math.min(t.length, r.line); i++) {
    if (/^\s*(@override|override\b|@OverRide|@Override|@override\s*$)/.test(t[i])) {
      r.reasons.push("override"); r.dead = false; overrideCount++
      break
    }
  }
}

const total = rows.length
const dead = rows.filter((r) => r.dead).length
const reasonCounts: Record<string, number> = {}
for (const r of rows) for (const reason of new Set(r.reasons)) reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1
writeFileSync(outPath!, JSON.stringify({
  summary: {
    symbolCandidates: total,
    measuredFalsePositive: total - dead,
    measuredFalsePositivePct: Number(((total - dead) / total * 100).toFixed(1)),
    notClearedByAnyChannel: dead,
    clearedByReason: reasonCounts,
  },
  rows,
}, null, 1))
console.log(JSON.stringify({
  symbolCandidates: total,
  measuredFalsePositive: total - dead,
  measuredFalsePositivePct: Number(((total - dead) / total * 100).toFixed(1)),
  notClearedByAnyChannel: dead,
  clearedByReason: reasonCounts,
}, null, 1))
