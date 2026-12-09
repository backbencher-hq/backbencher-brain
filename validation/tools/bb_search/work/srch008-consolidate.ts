// SRCH-008 evidence consolidator: joins the RED (pre-fix) measurement with the
// GREEN (post-fix) MCP-door captures into one file a reader can audit, keeping
// only the tool's own declared fields plus the byte size actually delivered.
// Run: npx tsx validation/tools/bb_search/work/srch008-consolidate.ts
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const audit = path.resolve(here, "..", "audit")
const read = (f: string) => JSON.parse(readFileSync(path.join(audit, f), "utf8"))

function pick(doc: any, label: string) {
  const call = doc.calls.find((c: any) => c.label === label)
  if (!call) return null
  const p = call.parsed ?? {}
  return {
    label,
    args: call.args,
    deliveredBytes: String(call.text ?? "").length,
    ms: Math.round(call.ms),
    returned: p.returned,
    totalMatches: p.totalMatches,
    truncated: p.truncated,
    truncationReason: p.truncationReason,
    pageLimit: p.pageLimit,
    pageLimitIsDefault: p.pageLimitIsDefault,
    nextOffset: p.nextOffset,
    payloadChars: p.payloadChars,
    payloadMaxChars: p.payloadMaxChars,
  }
}

const red = read("srch007-measurement.json")
const redRow = red.calls.find((c: any) => c.label === "srch007.symbol.common")
const redLimit5 = red.calls.find((c: any) => c.label === "srch007.symbol.common.limit5")

const g1 = read("srch008-GREEN-sampleapp.json")   // default/limit5/offset100/bigpage/rare
const g4 = read("srch008-GREEN4-sampleapp.json")  // bounded byte cap after the enrichment-first fix

const greenLabels = [
  "srch008.default", "srch008.limit5", "srch008.offset100",
  "srch008.offset100.limit5", "srch008.offset7800", "srch008.rare",
]

const out = {
  what: "SRCH-008 — symbol mode had an unbounded default answer. RED captured on pre-fix code; GREEN on the fixed source, both through the real MCP stdio door against the SampleApp index (read-only, BB_NO_AUTO_REFRESH=1). Every number below is a field the tool itself declared, plus the byte length the caller actually received.",
  RED_pre_fix: {
    "symbol default (title)": redRow
      ? { deliveredBytes: redRow.textBytes, ms: Math.round(redRow.ms), returned: redRow.parsed.returned, totalMatches: redRow.parsed.totalMatches, truncated: redRow.parsed.truncated }
      : null,
    "symbol limit:5 (title)": redLimit5
      ? { deliveredBytes: redLimit5.textBytes, ms: Math.round(redLimit5.ms), returned: redLimit5.parsed.returned, totalMatches: redLimit5.parsed.totalMatches, truncated: redLimit5.parsed.truncated }
      : null,
    defect: "the default answer was the COMPLETE match set with truncated:false — true and useless",
    source: "audit/srch007-measurement.json",
  },
  GREEN_post_fix: {
    paging: greenLabels.map((l) => pick(g1, l)).filter(Boolean),
    byteCeiling: [pick(g4, "srch008.bigpage"), pick(g4, "srch008.bigpage.offset1500")].filter(Boolean),
  },
}

writeFileSync(path.join(audit, "srch008-evidence.json"), JSON.stringify(out, null, 2) + "\n")
console.log(JSON.stringify(out.GREEN_post_fix, null, 1))
