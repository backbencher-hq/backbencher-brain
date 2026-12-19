// Grammars ALONE (no indexing). If RSS explodes here -> runtime WASM accounting.
// If flat -> the blow-up needs the indexer too (product interaction).
import { parseForSafety } from "../../../../src/ast/safety-primitives"
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
const files = ["a.ts","a.js","a.html","a.css","a.json","a.yaml","a.c","a.cpp","a.rs","a.go",
 "a.zig","A.java","a.kt","a.scala","a.groovy","a.py","a.rb","a.php","a.lua","a.pl","a.ex",
 "a.erl","a.hs","a.clj","a.swift","a.dart","a.cs","a.fs","a.r","a.sql","a.sh","a.ps1",
 "a.hcl","a.m","a.toml","a.xml","Makefile"]
console.log(`start rss=${rss()}MB`)
for (let pass = 1; pass <= 4; pass++) {
  for (const f of files) { try { await parseForSafety(f, 'x = "s"\n// c\n') } catch {} }
  console.log(`grammar pass ${pass} rss=${rss()}MB`)
}
console.log("DONE grammars-only")
