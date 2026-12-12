// validation/tools/bb_doc/work/sweep2/verify-budget-bytes.ts — DOC-013's gate.
//
// WHAT IT ASSERTS — the descriptor's own contract, on the payload the CALLER
// receives, across every mode and both formats:
//
//   "the output budget is enforced on the payload the caller receives:
//    quality.budget.estimatedTokens is measured on the decorated answer, and
//    estimatedTokens * 4 is never smaller than what was sent."
//
// WHY A GATE AND NOT A SENTENCE — the pre-fix handler measured `text.length`,
// which counts UTF-16 code units. A markdown document from this tool carries
// em-dashes (U+2014, 3 bytes each in UTF-8 but ONE unit in `length`), so the
// published number described a payload SMALLER than the bytes actually sent:
// measured 55 em-dashes = 110 bytes of under-count on one document, and
// `est*4 < bytes` on 6 of 6 mode x format combinations. A caller budgeting
// from `estimatedTokens` was handed a number the tool's own description says
// cannot be wrong.
//
// The gate reads BYTES, never `length`, because bytes are what the transport
// carries and what the contract names.
//
// Usage:
//   BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly \
//     npx tsx validation/tools/bb_doc/work/sweep2/verify-budget-bytes.ts
// Exit 0 = the contract held for every case.
import path from "node:path"
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"

const corpus = process.env.BB_DOC_CORPUS ?? "<corpus-root>/bettercap"
const projectPath = path.resolve(corpus)
const ctx: any = { projectId: getProjectId(projectPath), projectPath }

const CASES: Array<{ mode: string; target?: string }> = [
  { mode: "symbol", target: "ArpUpdate" },
  { mode: "file", target: "network/arp.go" },
  { mode: "module", target: "network" },
  { mode: "feature", target: "session" },
  { mode: "api", target: "http" },
  { mode: "project" },
  { mode: "coverage", target: "network" },
]
const BUDGETS = [800, 4000, 16000]

let checks = 0
let failed = 0
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) console.log(`  ok: ${label}`)
  else { failed++; console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

/** The declared token count, read from whichever surface the format renders. */
function declaredTokens(text: string, format: string): number | null {
  if (format === "json") {
    try {
      const doc = JSON.parse(text)
      const n = doc?.quality?.budget?.estimatedTokens
      return typeof n === "number" ? n : null
    } catch { return null }
  }
  // Markdown renders `- budget: <passed> (<est>/<max> tokens)`.
  for (const line of text.split("\n")) {
    const marker = "budget: "
    const at = line.indexOf(marker)
    if (at < 0) continue
    const open = line.indexOf("(", at)
    const slash = line.indexOf("/", open)
    if (open < 0 || slash < 0) continue
    const digits = line.slice(open + 1, slash).trim()
    if (digits.length && [...digits].every((ch) => ch >= "0" && ch <= "9")) return Number(digits)
  }
  return null
}

console.log(`BUDGET-BYTE CONTRACT — resolved on the payload the caller receives`)
console.log(`corpus ${projectPath}`)

for (const spec of CASES) {
  for (const format of ["markdown", "json"]) {
    for (const maxTokens of BUDGETS) {
      const args: any = { mode: spec.mode, format, maxTokens }
      if (spec.target) args.target = spec.target
      let text = ""
      let isError = false
      try {
        const r: any = await handler(args, ctx)
        text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
        isError = r?.isError === true
      } catch (err: any) {
        check(`${spec.mode}/${format}/${maxTokens} answers`, false, String(err?.message ?? err))
        continue
      }
      if (isError) { check(`${spec.mode}/${format}/${maxTokens} answers`, false, text.slice(0, 120)); continue }

      const bytes = Buffer.byteLength(text, "utf8")
      const est = declaredTokens(text, format)
      const label = `${spec.mode}/${format}/maxTokens=${maxTokens}`
      if (est === null) { check(`${label}: declares an estimatedTokens`, false, "no declared figure found"); continue }
      check(`${label}: estimatedTokens*4 >= bytes sent`, est * 4 >= bytes, `declared ${est} => ${est * 4} bytes, payload ${bytes} bytes (short by ${bytes - est * 4})`)
    }
  }
}

console.log("")
console.log(`BUDGET BYTES: ${checks - failed}/${checks} checks passed`)
if (failed) { console.log(`BUDGET BYTES: FAIL (${failed})`); process.exit(1) }
console.log("BUDGET BYTES: PASS — every declared figure covers the bytes actually sent")
process.exit(0)
