// Which shape leaks? (A) repeat ONE language many times, (B) rotate all languages.
import { parseForSafety } from "../../../../src/ast/safety-primitives"
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
const mode = process.argv[2]
if (mode === "one") {
  for (let i = 1; i <= 3000; i++) {
    await parseForSafety("a.ts", "const x = 1\n")
    if (i % 500 === 0) console.log(`one i=${i} rss=${rss()}MB`)
  }
} else {
  const files = ["a.ts","a.py","a.go","a.rs","a.c","a.cpp","a.java","a.kt","a.swift","a.rb","a.lua","a.sql"]
  for (let i = 1; i <= 240; i++) {
    for (const f of files) { try { await parseForSafety(f, "x=1\n") } catch {} }
    if (i % 40 === 0) console.log(`rotate i=${i} rss=${rss()}MB`)
  }
}
console.log("DONE " + mode)
