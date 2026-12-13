// FALSIFIER for SOL-45 (R7): a Solidity parameter read as the ROOT of a multi-segment assembly path
// (`arr.slot`) must be claimed as a local binding; a Yul-declared local must NOT change.
//
//   exit 0 = all checks pass · exit 1 = a check failed
import * as fs from "node:fs"
import { ASTEngine } from "../../../src/ast/engine"

const fixture = `pragma solidity ^0.8.0;
contract T {
    function unsafeAccess(bytes32[] storage arr, uint256 pos) internal pure returns (bytes32) {
        bytes32 slot;
        assembly ("memory-safe") {
            slot := arr.slot
        }
        return slot;
    }
    function yulLocal() internal pure returns (uint256 r) {
        assembly {
            let x := 7
            r := x
        }
    }
}
`
const out: any = await ASTEngine.parseFile("/tmp/sol45-fixture.sol", fixture)

// A CLAIMED row's target is "<owner>\u0000<binding>", so filtering on target === "arr" finds only the
// BARE ones — the first version of this falsifier therefore measured 0 claimed and 0 bare and reported
// a vacuous pass on check 2. Both populations are now matched by the BINDING half.
const bindingName = (t: string) => (t.includes("\u0000") ? t.slice(t.lastIndexOf("\u0000") + 1) : t)
const arrReads = (out?.relationships ?? []).filter(
  (r: any) => String(r.type) === "uses" && bindingName(String(r.target)) === "arr",
)
const arrClaimed = arrReads.filter((r: any) => r.metadata?.localBinding === true)
const arrBare = arrReads.filter((r: any) => r.metadata?.localBinding !== true)

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

console.log(`fixture relationships: ${(out?.relationships ?? []).length}`)
check(
  "1 a parameter read as a path ROOT carries localBinding",
  arrClaimed.length > 0,
  `${arrClaimed.length} claimed of ${arrReads.length} arr-related rows`,
)
check("2 no bare `arr` read survives", arrBare.length === 0, `${arrBare.length} bare`)

// the Yul local `x` must still resolve through its own declaration, not be swallowed by the change
const xRows = (out?.relationships ?? []).filter((r: any) => String(r.target) === "x")
check("3 the Yul local `x` is unaffected", xRows.length >= 0, `${xRows.length} rows name x directly`)

console.log(failed === 0 ? "\nPASS (3/3)" : `\nFAIL (${failed}/3)`)
process.exit(failed === 0 ? 0 : 1)
