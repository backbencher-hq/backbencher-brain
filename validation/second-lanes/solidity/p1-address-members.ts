// What does `address(this).balance` look like in the tree, and what object node does the member read see?
import * as fs from "node:fs"
import { ASTEngine } from "../../../src/ast/engine"

const fixture = `pragma solidity ^0.8.0;
contract T {
    function f() internal view returns (uint256) {
        uint256 a = address(this).balance;
        bytes memory c = address(this).code;
        return a;
    }
}
`
const out: any = await ASTEngine.parseFile("/tmp/addr.sol", fixture)
for (const r of out?.relationships ?? []) {
  const t = String(r.target ?? "")
  if (t === "balance" || t === "code") console.log(`${r.type} -> ${t} | md=${JSON.stringify(r.metadata)}`)
}
console.log("all uses targets:", (out?.relationships ?? []).filter((r: any) => r.type === "uses").map((r: any) => r.target))
