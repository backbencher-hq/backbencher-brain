// validation/tools/bb_doc/work/budget-honesty.ts — DOC-005: the `estimatedTokens*4 >= sent`
// contract, measured on the payload the CALLER RECEIVES through the real handler.
//
// The engine measures its own compact object. The handler decorates it (freshness
// envelope, auto-refresh line, indentation) and must enforce the budget on what it
// sends, not on what the engine measured. The contract is one-directional and hard:
//
//   declared.estimatedTokens * 4  >=  (bytes actually delivered)
//
// and when the answer could not fit, it must SAY so rather than return a silently
// short document. Both are asserted here on the handler's real output.
//
// Usage: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_doc/work/budget-honesty.ts <corpus>
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { handler } from "../../../../src/mcp/tools/bb_doc/handler"

const corpus = process.argv[2]
if (!corpus) { console.error("usage: budget-honesty.ts <corpus>"); process.exit(2) }
const projectPath = path.resolve(corpus)
const projectId = getProjectId(projectPath)

let checks = 0, passed = 0
const failures: string[] = []
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) { passed++; console.log(`  ok: ${label}`) } else { failures.push(`${label}${detail ? ` — ${detail}` : ""}`); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

const context = { projectId, projectPath } as any
async function call(args: any): Promise<string> {
  const result: any = await handler(args, context)
  const content = result?.content ?? []
  return content.map((c: any) => c?.text ?? "").join("")
}

console.log(`BUDGET HONESTY on ${projectPath}`)

for (const maxTokens of [500, 1500, 4000, 8000, 16000]) {
  for (const format of ["markdown", "json"]) {
    const text = await call({ mode: "project", format, maxTokens })
    const delivered = text.length
    // Markdown does not print the word "estimatedTokens"; it prints the Quality
    // block as `- budget: <passed> (<estimated>/<max> tokens)`. Reading that line is
    // the only correct parse — an earlier version of this prover regexed a stray
    // "4" out of the prose and reported a contract violation that was MY bug
    // (the GRPH-006 trap: searching the wrong shape and calling the absence a defect).
    const declared = format === "json"
      ? (() => { try { return Number(JSON.parse(text)?.quality?.budget?.estimatedTokens ?? -1) } catch { return -1 } })()
      : (() => { const m = /^- budget:.*?\((\d+)\/\d+ tokens\)/m.exec(text); return m ? Number(m[1]) : -1 })()
    // The contract under test: declaration >= delivery. A -1 means the field was not
    // found, which is itself a failure to declare.
    check(`maxTokens=${maxTokens} ${format}: declared estimatedTokens present`, declared > 0, `declared=${declared}`)
    if (declared > 0) {
      check(`maxTokens=${maxTokens} ${format}: declared*4 (${declared * 4}) >= delivered (${delivered})`, declared * 4 >= delivered)
    }
    // The budget must BIND where binding is possible, but the tool's own contract
    // says a document whose REQUIRED sections cannot fit returns the smallest honest
    // rendering and DECLARES the shortfall — it does not truncate a required section
    // to hit a number. So the invariant is not "delivered <= maxTokens*4" (that
    // would be the tool lying about its floor); it is "either the payload fits, or
    // `budget.passed` is false AND the shortfall is declared with the floor named".
    const overBudget = delivered > maxTokens * 4
    if (overBudget) {
      const declaredShortfall = format === "json"
        ? (() => { try { return JSON.parse(text)?.quality?.budget?.passed === false } catch { return false } })()
        : /^- budget: false /m.test(text)
      const namesFloor = /smallest honest rendering|cannot fit inside/i.test(text)
      check(`maxTokens=${maxTokens} ${format}: over-budget payload DECLARES it and names the floor`, declaredShortfall && namesFloor,
        `declaredShortfall=${declaredShortfall} namesFloor=${namesFloor}`)
    } else {
      check(`maxTokens=${maxTokens} ${format}: payload fits inside the requested budget`, true)
    }
    if (maxTokens === 500) {
      const big = await call({ mode: "project", format, maxTokens: 16000 })
      check(`maxTokens 500 ${format}: SMALL budget produces a SHORTER payload than 16000`, delivered < big.length, `small=${delivered} big=${big.length}`)
    }
  }
}

// A budget that cannot possibly fit must DECLARE the shortfall instead of pretending.
{
  const text = await call({ mode: "project", format: "json", maxTokens: 1 })
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* refusal shape */ }
  if (parsed) {
    const budget = parsed?.quality?.budget
    check("maxTokens=1: the answer DECLARES the budget shortfall (budget.passed false)",
      budget?.passed === false, JSON.stringify(budget))
    check("maxTokens=1: the declaration still brackets the delivery OR the answer is a named refusal",
      (typeof budget?.estimatedTokens === "number" && budget.estimatedTokens * 4 >= text.length) || /refus|too small|cannot/i.test(text),
      `declared=${budget?.estimatedTokens} delivered=${text.length}`)
  } else {
    check("maxTokens=1: either a JSON declaration or a NAMED refusal, never a silent empty answer",
      /refus|too small|cannot|must be/i.test(text), text.slice(0, 160))
  }
}

console.log(`\nBUDGET HONESTY: ${passed}/${checks} checks passed`)
if (failures.length) { console.log("FAILURES:"); for (const f of failures) console.log(`  - ${f}`); console.log("BUDGET HONESTY: FAIL"); process.exit(1) }
console.log("BUDGET HONESTY: PASS")
process.exit(0)
