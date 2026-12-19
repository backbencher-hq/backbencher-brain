// Engine directly, deleting the tree each time — isolates ASTEngine.parseTree.
import { ASTEngine } from "../../../../src/ast/engine"
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
const files = ["a.ts","a.py","a.go","a.rs","a.c","a.cpp","a.java","a.kt","a.swift","a.rb","a.lua","a.sql"]
console.log(`start rss=${rss()}MB`)
for (let pass = 1; pass <= 3; pass++) {
  for (const f of files) {
    try {
      const { tree } = await ASTEngine.parseTree(f, "x=1\n")
      if (tree && typeof tree.delete === "function") tree.delete()
    } catch {}
  }
  console.log(`engine pass ${pass} rss=${rss()}MB`)
}
console.log("DONE engine-direct")
