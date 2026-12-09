// validation/tools/bb_doc/work/verify-budget-notes.ts — DOC-006's gate.
//
// THE DEFECT: a document that dropped items for the output budget quoted the
// ENGINE'S WORKING BUDGET as the caller's ceiling. Requesting 1500 tokens produced
// "18 more inventory item(s) were dropped to stay inside the 1-token budget" —
// a sentence about a ceiling the caller never set, telling them to raise a budget
// they had already raised. §0.8b: the fact must not disagree with the sentence.
//
// WHAT THIS GATE ASSERTS, through the REAL handler (so the retry loop is exercised):
//   B1  every "dropped to stay inside the N-token budget" note quotes N == the
//       maxTokens the caller actually passed
//   B2  the "cannot fit inside N tokens" shortfall note likewise quotes the caller's N
//   B3  the declaration brackets the delivery: estimatedTokens*4 >= delivered bytes
//   B4  a smaller budget really delivers fewer bytes (the budget binds)
//
// Usage: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_doc/work/verify-budget-notes.ts <corpus>
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { handler } from "../../../../src/mcp/tools/bb_doc/handler"

const corpus = process.argv[2]
if (!corpus) { console.error("usage: verify-budget-notes.ts <corpus>"); process.exit(2) }
const projectPath = path.resolve(corpus)
const projectId = getProjectId(projectPath)
const ctx: any = { projectId, projectPath }

let checks = 0, passed = 0
const failures: string[] = []
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) { passed++; console.log(`  ok: ${label}`) } else { failures.push(label + (detail ? ` — ${detail}` : "")); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

async function call(args: any): Promise<string> {
  const r: any = await handler(args, ctx)
  return (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
}

const BUDGETS = [500, 1500, 4000, 8000]
const sizes: Array<[number, number]> = []

for (const format of ["markdown", "json"]) {
  for (const maxTokens of BUDGETS) {
    const text = await call({ mode: "project", maxTokens, format })
    sizes.push([maxTokens, text.length])
    // B1 — the drop note must name the caller's ceiling, never an internal one.
    let dropQuotes: number[] = []
    if (format === "json") {
      try {
        const parsed = JSON.parse(text)
        dropQuotes = (parsed.unknowns ?? [])
          .map((u: any) => String(u.statement))
          .filter((s: string) => s.includes("were dropped to stay inside the"))
          .map((s: string) => Number(/inside the (\d+)-token budget/.exec(s)?.[1] ?? -1))
      } catch { /* handled by B3's parse check */ }
    } else {
      dropQuotes = [...text.matchAll(/inside the (\d+)-token budget/g)].map((m) => Number(m[1]))
    }
    check(`B1 ${format} maxTokens=${maxTokens}: every drop note quotes the caller's ceiling (${maxTokens})`,
      dropQuotes.every((n) => n === maxTokens),
      dropQuotes.length ? `quoted ${JSON.stringify([...new Set(dropQuotes)])}` : "no drop notes on this answer")

    // B2 — the shortfall note (when present) names the same ceiling.
    const shortfall = format === "json"
      ? (() => { try { return (JSON.parse(text).unknowns ?? []).map((u: any) => String(u.statement)).find((s: string) => s.includes("cannot fit inside")) } catch { return undefined } })()
      : /cannot fit inside (\d+) tokens/.exec(text)?.[0]
    if (shortfall) {
      const n = Number(/inside (\d+) tokens/.exec(shortfall)?.[1] ?? -1)
      check(`B2 ${format} maxTokens=${maxTokens}: the shortfall note quotes the caller's ceiling`, n === maxTokens, `quoted ${n}`)
    }

    // B3 — the declaration brackets the delivery on the payload the CALLER receives.
    let declared = -1
    if (format === "json") { try { declared = Number(JSON.parse(text)?.quality?.budget?.estimatedTokens ?? -1) } catch { declared = -1 } }
    else { const m = /^- budget:.*?\((\d+)\/\d+ tokens\)/m.exec(text); declared = m ? Number(m[1]) : -1 }
    check(`B3 ${format} maxTokens=${maxTokens}: estimatedTokens present`, declared > 0, `declared=${declared}`)
    if (declared > 0) {
      check(`B3 ${format} maxTokens=${maxTokens}: declared*4 (${declared * 4}) >= delivered (${text.length})`, declared * 4 >= text.length)
    }
  }
}

// B4 — the budget BINDS: the smallest request delivers fewer bytes than the largest.
const mdSizes = sizes.filter((_, i) => i < BUDGETS.length)
const smallest = mdSizes.find(([b]) => b === BUDGETS[0])![1]
const largest = mdSizes.find(([b]) => b === BUDGETS[BUDGETS.length - 1])![1]
check(`B4 markdown: ${BUDGETS[0]}-token answer (${smallest} B) is SHORTER than ${BUDGETS[BUDGETS.length - 1]}-token (${largest} B)`,
  smallest < largest)

console.log(`\nBUDGET NOTES: ${passed}/${checks} checks passed`)
if (failures.length) { console.log("FAILURES:"); for (const f of failures) console.log(`  - ${f}`); console.log("BUDGET NOTES: FAIL"); process.exit(1) }
console.log("BUDGET NOTES: PASS")
process.exit(0)
