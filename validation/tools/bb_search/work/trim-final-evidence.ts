// Trim the final MCP-door capture to a committable summary: keep the tool's own
// declared fields plus the byte length the caller received, drop the echoed rows.
// Run: npx tsx validation/tools/bb_search/work/trim-final-evidence.ts
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const audit = path.resolve(here, "..", "audit")
const doc = JSON.parse(readFileSync(path.join(audit, "srch-final-GREEN.json"), "utf8"))

const out = {
  note:
    "SRCH final end-to-end check at HEAD through the real MCP stdio door (SampleApp index, " +
    "read-only, BB_NO_AUTO_REFRESH=1). The raw door capture echoed every returned row and is " +
    "13k+ lines; each call below keeps the tool's own declared fields plus the byte length " +
    "the caller actually received.",
  calls: doc.calls.map((c: any) => {
    if (c.label === "__init__") return c
    const p = c.parsed ?? {}
    const row: Record<string, unknown> = {
      label: c.label,
      args: c.args,
      isError: c.isError,
      deliveredBytes: String(c.text ?? "").length,
      ms: Math.round(c.ms),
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
    if (c.isError) row.errorText = String(c.text ?? "").slice(0, 180)
    return row
  }),
}

const target = path.join(audit, "srch-final-evidence.json")
writeFileSync(target, JSON.stringify(out, null, 2) + "\n")
console.log("wrote", target, readFileSync(target).length, "bytes")
