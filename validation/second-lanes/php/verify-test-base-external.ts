// FALSIFIER for PHP-TESTBASE: a member call inside a class that extends PHPUnit's `TestCase` names
// FRAMEWORK surface, not a project method, so it must carry `isExternalTarget` + a named reason —
// while an ordinary class's member calls must NOT be flagged.
//
// The CONTROL (check 2) is the point: without it, a "fix" that flagged every call would pass check 1.
//
// exit 0 = all pass · exit 1 = a check failed
import * as fs from "node:fs"
import { ASTEngine } from "../../../src/ast/engine"

const TEST_FILE = "<corpus-root>/bb_tests/repositories/phpmyadmin/tests/unit/WebAuthn/CBORDecoderTest.php"
const CONTROL_FILE = "<corpus-root>/bb_tests/repositories/phpmyadmin/src/Config.php"

const callsOf = async (path: string) => {
  const out: any = await ASTEngine.parseFile(path, fs.readFileSync(path, "utf8"))
  return (out?.relationships ?? []).filter((r: any) => String(r.type) === "calls")
}

const testCalls = await callsOf(TEST_FILE)
const testFlagged = testCalls.filter((r: any) => r.metadata?.isExternalTarget === true)
const withReason = testFlagged.filter((r: any) => typeof r.metadata?.externalReason === "string")

const controlCalls = await callsOf(CONTROL_FILE)
const controlFlagged = controlCalls.filter((r: any) => r.metadata?.isExternalTarget === true)

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

console.log(`test class: ${testCalls.length} calls, ${testFlagged.length} flagged`)
console.log(`control   : ${controlCalls.length} calls, ${controlFlagged.length} flagged`)

check("0 non-vacuity — the test class has calls to flag", testCalls.length > 0, String(testCalls.length))
check("1 test-class member calls are flagged external", testFlagged.length > 0, `${testFlagged.length}/${testCalls.length}`)
check("2 CONTROL — an ordinary class's calls are NOT flagged", controlFlagged.length === 0, `${controlFlagged.length}/${controlCalls.length}`)
check("3 every flag carries a named reason", withReason.length === testFlagged.length, `${withReason.length}/${testFlagged.length}`)
check(
  "4 the old metadata is preserved (nothing lost)",
  testFlagged.every((r: any) => r.metadata?.phpSpecific === true),
  "phpSpecific present on every flagged row",
)

console.log(failed === 0 ? "\nPASS (5/5)" : `\nFAIL (${failed}/5)`)
process.exit(failed === 0 ? 0 : 1)
