// validation/tools/bb_doc/work/sweep2/verify-declared-absence.ts — DOC-014's gate.
//
// WHAT IT ASSERTS — a target the index does not hold is REFUSED BY NAME, in every
// mode that resolves a target. A documentation tool that answers "no such file"
// with a document describing OTHER files, and calls it `passed`, is worse than no
// document: it reads as authoritative.
//
// The assertion is on the EFFECT (an error that NAMES the target), not on the call
// failing: a refusal whose text does not name what was asked for is not actionable
// and does not count.
//
// Usage: BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly \
//   npx tsx validation/tools/bb_doc/work/sweep2/verify-declared-absence.ts
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"

const corpus = "<corpus-root>/bettercap"
const ctx: any = { projectId: getProjectId(corpus), projectPath: corpus }

let checks = 0
let failed = 0
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else { failed++; console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

/** A refusal that does not name the target is not a refusal a caller can act on. */
async function expectRefusal(mode: string, target: string, kind: string): Promise<void> {
  const r: any = await handler({ mode, target, limit: 5 }, ctx)
  const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
  const isError = r?.isError === true
  const label = `${mode} target "${target}" is REFUSED as a ${kind}`
  if (!isError) {
    // A non-refusal is only acceptable if it is honestly empty and does not pass.
    let doc: any = null
    try { doc = JSON.parse(text) } catch { /* markdown */ }
    const facts = doc ? doc.sections.reduce((a: number, s: any) => a + s.facts.length, 0) : -1
    check(label, false, `answered instead: facts=${facts} passed=${doc ? doc.quality.passed : "?"}`)
    return
  }
  check(label, text.includes(target) || text.includes(target.replace(/^\.\.\//, "")), `refusal does not name the target: ${text.slice(0, 140)}`)
}

console.log("DECLARED ABSENCE — a target the index does not hold")
for (const target of ["no/such/file_zzz.go", "totally_bogus_zz.go", "zzz_absent_dir/file.go"]) {
  await expectRefusal("file", target, "missing file")
}
for (const target of ["no/such/dir_zzz", "zzz_absent_module"]) {
  await expectRefusal("module", target, "missing module")
}

// A REAL target must still answer: a gate that refuses everything proves nothing.
const real = await handler({ mode: "file", target: "network/arp.go", limit: 5 }, ctx)
const realText = (real as any)?.content?.map((c: any) => c?.text ?? "").join("") ?? ""
check("file mode still ANSWERS a file the index holds", (real as any)?.isError !== true && realText.length > 200, realText.slice(0, 100))

console.log("")
console.log(`DECLARED ABSENCE: ${checks - failed}/${checks} checks passed`)
if (failed) { console.log(`DECLARED ABSENCE: FAIL (${failed})`); process.exit(1) }
console.log("DECLARED ABSENCE: PASS — every absent target is refused by name")
process.exit(0)
