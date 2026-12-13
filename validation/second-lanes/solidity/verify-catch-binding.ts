// FALSIFIER for SOL-47 (R7): a `catch (bytes memory reason)` parameter must (a) publish the caught-error
// `references` edge and (b) be registered as a function-scope binding so an assembly read of it is
// CLAIMED rather than published bare.
//
// exit 0 = all checks pass · exit 1 = a check failed
import { ASTEngine } from "../../../src/ast/engine"

const fixture = `pragma solidity ^0.8.0;
contract T {
    function f() internal {
        try this.g() returns (uint256 v) {
            v;
        } catch (bytes memory reason) {
            assembly ("memory-safe") {
                revert(add(reason, 0x20), mload(reason))
            }
        }
    }
    function g() external pure returns (uint256) { return 1; }
}
`
const out: any = await ASTEngine.parseFile("/tmp/sol47-fixture.sol", fixture)
const rels = out?.relationships ?? []
const bindingName = (t: string) => (t.includes("\u0000") ? t.slice(t.lastIndexOf("\u0000") + 1) : t)

const caughtRef = rels.filter((r: any) => String(r.type) === "references" && r.metadata?.isCaughtError === true)
const reasonUses = rels.filter((r: any) => String(r.type) === "uses" && bindingName(String(r.target)) === "reason")
const claimed = reasonUses.filter((r: any) => r.metadata?.localBinding === true)
const bare = reasonUses.filter((r: any) => r.metadata?.localBinding !== true)

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

check("1 the caught-error `references` edge exists", caughtRef.length > 0, `${caughtRef.length} row(s)`)
check("2 an assembly read of the catch parameter is CLAIMED", claimed.length > 0, `${claimed.length} claimed`)
check("3 no bare `reason` read survives", bare.length === 0, `${bare.length} bare`)

console.log(failed === 0 ? "\nPASS (3/3)" : `\nFAIL (${failed}/3)`)
process.exit(failed === 0 ? 0 : 1)
