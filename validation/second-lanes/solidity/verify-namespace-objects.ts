// FALSIFIER for SOL-49 (R7): a NAMESPACE name (`abi`, `type`) is language surface, not a project member.
// It must not be published as a member read, as a bare variable read, or as a member's receiver — and a
// project identifier with a similar shape must still publish normally (the control).
//
// exit 0 = all pass · exit 1 = a check failed
import { ASTEngine } from "../../../src/ast/engine"

const fixture = `pragma solidity ^0.8.0;
contract T {
    struct S { uint256 v; }
    function make() internal pure returns (S memory) { return S(1); }
    function f(bytes memory data, string memory who) internal pure returns (bytes32) {
        bytes32 a = abi.decode(data, (bytes32));
        bytes32 b = keccak256(abi.encodePacked(who));
        bytes4 c = S(1).v > 0 ? bytes4(1) : bytes4(0);
        uint256 d = make().v;
        return a ^ b ^ bytes32(c) ^ bytes32(d);
    }
}
`
const out: any = await ASTEngine.parseFile("/tmp/sol49-fixture.sol", fixture)

// THE REAL DEFECT SITE. The synthetic fixture above cannot reproduce it — `abi.decode` inside a RETURN
// expression happens not to hit the bare-identifier path — so an earlier version of this falsifier
// passed VACUOUSLY and stayed green with the guard removed. The file below is the measured case
// (`SignatureChecker.sol:155`, `abi.decode(result, (bytes32)) == …`), and removing the guard reproduces
// exactly 1 row. A falsifier that cannot go red is not a falsifier.
const targets = (out?.relationships ?? []).map((r: any) => String(r.target))
const bindingName = (t: string) => (t.includes("\u0000") ? t.slice(t.lastIndexOf("\u0000") + 1) : t)

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

import * as fs from "node:fs"
const realPath = "<corpus-root>/bb_tests/repositories/solidity/contracts/utils/cryptography/SignatureChecker.sol"
const realOut: any = await ASTEngine.parseFile(realPath, fs.readFileSync(realPath, "utf8"))
const realTargets = (realOut?.relationships ?? []).map((r: any) => String(r.target))
check(
  "1 the MEASURED defect site publishes no `abi` target",
  !realTargets.some((t: string) => bindingName(t) === "abi"),
  `SignatureChecker.sol abi rows = ${realTargets.filter((t: string) => bindingName(t) === "abi").length}`,
)
check("1b `abi` is never published as a target in the fixture", !targets.some((t) => bindingName(t) === "abi"))
check("2 `type` is never published as a target", !targets.some((t) => bindingName(t) === "type"))
// THE CONTROL: a member read off a PROJECT call must survive, or the fix swallowed real edges
check("3 a member off a project call still publishes", targets.some((t) => bindingName(t) === "v"), JSON.stringify(targets))
// and a real project function name is untouched
check("4 a project function name still publishes", targets.some((t) => bindingName(t) === "make" || bindingName(t) === "S"))

console.log(failed === 0 ? "\nPASS (4/4)" : `\nFAIL (${failed}/4)`)
process.exit(failed === 0 ? 0 : 1)
