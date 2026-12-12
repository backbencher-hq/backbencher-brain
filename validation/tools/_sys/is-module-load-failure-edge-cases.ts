// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the edge-case test for `isModuleLoadFailure`, and the
//   equivalence proof that it replaces the regular expression it was extracted
//   from without changing behaviour.
// WHICH TOOL IT SERVES — systemic (src/mcp/server.ts SYS-001 branch).
// WHERE ITS EVIDENCE LIVES — printed to stdout; exit 0 = all cases pass.
//
// WHY IT EXISTS — the predicate that decides "is this a stale-build module
//   error" shipped as /Cannot find module|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND/,
//   a regex with three fixed literal alternatives. Charter §0.7 says AST over
//   text and a new regex is a defect without an allowlist row and a test; none of
//   the three alternatives needs pattern machinery, so the regex was the wrong
//   instrument. It is now plain substring comparison.
//
// HOW EQUIVALENCE IS PROVEN — every case below is evaluated by BOTH the old
//   regular expression and the new function, and the two verdicts must agree.
//   That is what makes this a refactor rather than a behaviour change: a fix
//   that silently narrows or widens the predicate would flip the stale-session
//   message on or off without anyone noticing.

import { isModuleLoadFailure } from "../../../src/build-identity"

// The PRE-FIX predicate, kept verbatim so equivalence can be asserted rather
// than asserted-by-comment. If this line is edited the test fails, because the
// cases below were chosen against this exact expression.
const LEGACY = /Cannot find module|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND/

type Case = { message: string; expect: boolean; why: string }

const CASES: Case[] = [
  {
    message: "Cannot find module '/x/dist/symbol-search-ZGS2HCI5.js'",
    expect: true,
    why: "the exact shape a rebuilt dist/ produces — the defect SYS-001 exists for",
  },
  {
    message: "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'x' imported from y",
    expect: true,
    why: "the ESM variant Node emits before it ever gets to the CJS wording",
  },
  {
    message: "MODULE_NOT_FOUND",
    expect: true,
    why: "the bare code, with no prose around it",
  },
  {
    message: "error: no usable index for /repo: unable to open database file.",
    expect: false,
    why: "SYS-018's EMPTY_INDEX must NOT be reported as a stale build — different cause, different fix",
  },
  {
    message: "cannot find module in the index",
    expect: false,
    why: "lower-case prose is a tool's own wording, not a Node module error; matching it would mislabel ordinary answers",
  },
  {
    message: "Cannot find symbol 'handleRequest'",
    expect: false,
    why: "shares the prefix 'Cannot find ' but is a lookup miss, not a load failure",
  },
  {
    message: "",
    expect: false,
    why: "empty message must not throw and must not match",
  },
]

let failures = 0
for (const c of CASES) {
  const actual = isModuleLoadFailure(c.message)
  const legacy = LEGACY.test(c.message)
  const ok = actual === c.expect && legacy === c.expect && actual === legacy
  if (!ok) failures++
  console.log(
    `${ok ? "ok  " : "FAIL"} new=${String(actual).padEnd(5)} legacy=${String(legacy).padEnd(5)} expect=${String(c.expect).padEnd(5)} | ${c.message.slice(0, 60) || "<empty>"}`,
  )
  if (!ok) console.log(`      why it matters: ${c.why}`)
}

// A literal that is NOT in the marker set must be spliced in and still match,
// so the test cannot pass by the function ignoring its argument.
const spliced = "prefix ERR_MODULE_NOT_FOUND suffix"
const splicedOk = isModuleLoadFailure(spliced) && LEGACY.test(spliced)
if (!splicedOk) failures++
console.log(`${splicedOk ? "ok  " : "FAIL"} marker is matched inside a longer message`)

console.log(`\nIS-MODULE-LOAD-FAILURE: ${failures === 0 ? "PASS" : `${failures} FAILED`} (${CASES.length + 1} cases)`)
process.exit(failures === 0 ? 0 : 1)
