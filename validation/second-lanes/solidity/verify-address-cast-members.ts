// FALSIFIER for SOL-46 (R7): a member read off an `address`/`payable` CAST is a member of the LANGUAGE's
// address type, never a project declaration; a member read off a project call is unchanged.
//
// exit 0 = all checks pass · exit 1 = a check failed
import { ASTEngine } from "../../../src/ast/engine"

const fixture = `pragma solidity ^0.8.0;
contract T {
    struct S { uint256 v; }
    function make() internal pure returns (S memory) { return S(1); }
    function f(address x) internal view returns (uint256, uint256, uint256) {
        uint256 a = address(this).balance;
        uint256 b = payable(x).balance;
        bytes memory c = address(this).code;
        uint256 d = make().v;
        return (a, b, d);
    }
}
`
const out: any = await ASTEngine.parseFile("/tmp/sol46-fixture.sol", fixture)
const usesTargets = (out?.relationships ?? [])
  .filter((r: any) => String(r.type) === "uses")
  .map((r: any) => String(r.target))

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

console.log(`uses targets: ${JSON.stringify(usesTargets)}`)
check("1 `address(this).balance` publishes no member read", !usesTargets.includes("balance"))
check("2 `payable(x).balance` publishes no member read", usesTargets.filter((t: string) => t === "balance").length === 0)
check("3 `address(this).code` publishes no member read", !usesTargets.includes("code"))
// THE CONTROL: a member read off a PROJECT call must survive, or the fix swallowed real edges
check("4 a member off a project call still publishes", usesTargets.includes("v"), `targets=${JSON.stringify(usesTargets)}`)

console.log(failed === 0 ? "\nPASS (4/4)" : `\nFAIL (${failed}/4)`)
process.exit(failed === 0 ? 0 : 1)
