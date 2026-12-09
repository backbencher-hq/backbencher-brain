// verify-anlz003.ts — a scoped answer must never be indistinguishable from an
// empty project. Asserts the SCOPE is echoed, the emptiness is DECLARED, and the
// two different facts ("nothing under this path" vs "nothing anywhere") differ.
import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
let fail = 0
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "ok" : "FAIL"}: ${label}${ok ? "" : " — " + detail}`)
  if (!ok) fail++
}
const MODES = ["dependencies", "test_mapping", "test_gaps", "test_quality"] as const
const SCOPED = "lib/bloc"
const EMPTY = "zzz/definitely-no-such-path"

for (const mode of MODES) {
  const unscoped = await callAnalyze(DIR, { mode, limit: 3 })
  const scoped = await callAnalyze(DIR, { mode, filePath: SCOPED, limit: 3 })
  const empty = await callAnalyze(DIR, { mode, filePath: EMPTY, limit: 3 })

  check(`${mode}: unscoped answer declares scope null (not absent)`,
    scoped.json?.summary?.scope !== undefined && unscoped.json?.summary?.scope === null,
    JSON.stringify(unscoped.json?.summary?.scope))
  check(`${mode}: scoped answer ECHOES the scope it used`,
    scoped.json?.summary?.scope === SCOPED, JSON.stringify(scoped.json?.summary?.scope))
  check(`${mode}: scope is echoed even when it matches nothing`,
    empty.json?.summary?.scope === EMPTY, JSON.stringify(empty.json?.summary?.scope))
  check(`${mode}: an empty scoped answer DECLARES scopeEmpty`,
    empty.json?.summary?.scopeEmpty === true, JSON.stringify(empty.json?.summary?.scopeEmpty))
  // `scopeEmpty` must agree with what the answer actually carries — asserting a
  // FIXED expected value here was wrong: `lib/bloc` genuinely has no test files,
  // so a true there is correct for test_quality and false for dependencies. The
  // invariant is the AGREEMENT, which is what a consumer depends on.
  const carries = scoped.json?.summary?.returned ?? scoped.json?.["files"]?.length ?? scoped.json?.["dependencies"]?.length ?? 0
  check(`${mode}: scopeEmpty agrees with the returned row count`,
    scoped.json?.summary?.scopeEmpty === (carries === 0),
    `scopeEmpty=${JSON.stringify(scoped.json?.summary?.scopeEmpty)} rows=${carries}`)
  // The trailings-slash form must normalize to the same value the rows used.
  const slash = await callAnalyze(DIR, { mode, filePath: SCOPED + "/", limit: 3 })
  check(`${mode}: a trailing-slash scope normalizes to the same echoed value`,
    slash.json?.summary?.scope === SCOPED, JSON.stringify(slash.json?.summary?.scope))
}

// THE DISTINGUISHING FACT: the pre-fix answer for mode test_quality was
// `totalFiles: 0` with no scope in BOTH cases. Those two payloads must no longer
// be identical — that is the whole defect.
const qa = await callAnalyze(DIR, { mode: "test_quality", filePath: EMPTY, limit: 3 })
const qb = await callAnalyze(DIR, { mode: "test_quality", limit: 3 })
check("ANLZ-003 'nothing under this path' and 'no tests anywhere' are no longer the same payload",
  JSON.stringify(qa.json?.summary) !== JSON.stringify(qb.json?.summary),
  "both summaries identical: " + JSON.stringify(qa.json?.summary))

console.log(fail === 0 ? "\nANLZ-003: PASS" : `\nANLZ-003: ${fail} FAILURE(S)`)
process.exit(fail === 0 ? 0 : 1)
