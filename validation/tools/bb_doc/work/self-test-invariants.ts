// validation/tools/bb_doc/work/self-test-invariants.ts — proves the citation-invariant
// gate's predicates can FAIL.
//
// WHY THIS EXISTS (§0.3, and three gate defects this campaign): a gate that cannot go
// red is a gate defect, and a gate whose only red proof is a mutant that does not
// reproduce is worse — it reports PASS while asserting nothing. The DOC-002 fix
// (an edge whose source file cannot be named must not borrow the documented symbol's
// file:line) could not be reproduced as a live corpus mutant, because whether the
// engine fetches that particular edge depends on fetch order and cap. So the
// PREDICATE is proved directly: feed the gate's exact rule a citation shaped like the
// defect and require it to reject; feed it correct citations and require acceptance.
//
// This is a SELF-TEST of the checker, not a claim about the engine. The engine's real
// behaviour is covered by verify-citation-invariants.ts on two live corpora.
//
// Usage: npx tsx validation/tools/bb_doc/work/self-test-invariants.ts
import { readFileSync } from "node:fs"
import path from "node:path"

let checks = 0
let passed = 0
function check(label: string, condition: boolean, detail = ""): void {
  checks++
  if (condition) { passed++; console.log(`  ok: ${label}`) } else console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
}

// ── the predicates, copied from verify-citation-invariants.ts verbatim ──────────
// (copied deliberately: a self-test that imported the gate's internals could be made
//  to pass by changing what it imports. These are the rules, restated.)
function idSpan(id: string): { start: number; end: number | null } | null {
  const parts = id.split(":")
  const last = parts[parts.length - 1]
  const dash = last.indexOf("-")
  if (dash > 0) {
    const start = Number(last.slice(0, dash)); const end = Number(last.slice(dash + 1))
    if (Number.isInteger(start) && Number.isInteger(end) && start > 0) return { start, end }
    return null
  }
  if (/^\d+$/.test(last)) {
    const before = parts[parts.length - 2] ?? ""
    if (before.includes("/") || before.includes(".") || parts.length === 2) {
      const n = Number(last); if (n > 0) return { start: n, end: null }
    }
  }
  return null
}
const i1Violates = (id: string, lineStart: number | null, lineEnd: number | null): boolean => {
  const span = idSpan(id)
  if (!span || lineStart == null) return false
  if (span.start !== lineStart) return true
  if (span.end != null && lineEnd != null && span.end !== lineEnd) return true
  if (span.end != null && lineEnd == null && span.end > span.start) return true
  return false
}
const i6Violates = (text: string, lineStart: number | null, lineEnd: number | null): boolean => {
  if (lineStart == null) return false
  const lines = text.split(/\r?\n/)
  const span = lines.slice(lineStart - 1, lineEnd ?? lineStart).join("")
  return !span.trim()
}

// ── the fixture: a file whose line 11 is blank, mirroring the real SampleApp shape ─
const FIXTURE = ["// c1", "// c2", "// c3", "// c4", "// c5", "// c6", "// c7", "// c8", "// c9", "// c10", "", "// c12", "const x = 1"].join("\n")

console.log("SELF-TEST citation invariants — can each predicate actually fail?")

// I1 — the DOC-001 shape: the id encodes a multi-line span, the fields carry start only.
check("I1 rejects id 'path:f:20-60' with lineEnd=null (the DOC-001 defect)",
  i1Violates("symbol:network/arp.go:ArpUpdate:20-60", 20, null) === true)
check("I1 rejects id start disagreeing with lineStart",
  i1Violates("symbol:a.ts:fn:20-30", 25, 30) === true)
check("I1 rejects id end disagreeing with lineEnd",
  i1Violates("symbol:a.ts:fn:20-30", 20, 35) === true)
check("I1 ACCEPTS the fixed shape (id span == fields)",
  i1Violates("symbol:network/arp.go:ArpUpdate:20-60", 20, 60) === false)
check("I1 ACCEPTS a single-line span with lineEnd null (a #L5 link is correct)",
  i1Violates("symbol:a.ts:fn:5-5", 5, null) === false)
check("I1 ACCEPTS an id with no span component",
  i1Violates("relationship:calls:11:a:b", 11, null) === false)

// I6 — the DOC-002 shape: the cited line is blank.
check("I6 rejects a citation to a BLANK line (the DOC-002 defect)",
  i6Violates(FIXTURE, 11, null) === true, "line 11 of the fixture is blank")
check("I6 ACCEPTS a citation to a line with content",
  i6Violates(FIXTURE, 13, null) === false)
check("I6 ACCEPTS a span that is blank at its start but holds code",
  i6Violates(FIXTURE, 11, 13) === false)
check("I6 does not fire without a line number",
  i6Violates(FIXTURE, null, null) === false)

console.log(`SELF-TEST: ${passed}/${checks} checks passed`)
if (passed !== checks) { console.log("SELF-TEST: FAIL"); process.exit(1) }
console.log("SELF-TEST: PASS — every predicate rejects its defect shape and accepts correct shapes")
process.exit(0)
