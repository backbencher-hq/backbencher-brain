// Does RSS accumulate across repeated full-language parse passes?
// If yes -> a leak in OUR cache (real bug). If flat -> a runtime/deployment limit.
import { parseForSafety } from "../../../../src/ast/safety-primitives"
const files = ["a.ts","a.js","a.html","a.css","a.json","a.yaml","a.c","a.cpp","a.rs","a.go",
 "a.zig","A.java","a.kt","a.scala","a.groovy","a.py","a.rb","a.php","a.lua","a.pl","a.ex",
 "a.erl","a.hs","a.clj","a.swift","a.dart","a.cs","a.fs","a.r","a.sql","a.sh","a.ps1",
 "a.hcl","a.m","a.toml","a.xml","Makefile"]
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
console.log(`pass 0 rss=${rss()}MB`)
for (let pass = 1; pass <= 3; pass++) {
  for (const f of files) { try { await parseForSafety(f, "x=1\n// c\n") } catch {} }
  global.gc?.()
  console.log(`pass ${pass} rss=${rss()}MB`)
}
console.log("DONE")
