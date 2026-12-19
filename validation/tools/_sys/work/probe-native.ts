import { parseForSafety } from "../../../../src/ast/safety-primitives"
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
const files = ["a.ts","a.py","a.go","a.rs","a.c","a.cpp","a.java","a.kt","a.swift","a.rb","a.lua","a.sql"]
for (let i = 1; i <= 240; i++) {
  for (const f of files) { try { await parseForSafety(f, "x=1\n") } catch {} }
  if (i % 60 === 0) console.log(`native i=${i} rss=${rss()}MB`)
}
console.log("DONE")
