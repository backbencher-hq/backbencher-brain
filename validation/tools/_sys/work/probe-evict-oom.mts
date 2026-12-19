// Is the leak the grammar (retained at :1067) or the parser/zone (deleted at :1066)?
// A language whose parser is evicted then re-requested costs a NEW grammar load.
import { parseForSafety } from "../../../../src/ast/safety-primitives"
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
// 12 languages, but ONE of them repeatedly, so eviction churns it.
const files = ["a.ts","a.py","a.go","a.rs","a.c","a.cpp","a.java","a.kt","a.swift","a.rb","a.lua","a.sql"]
console.log(`start rss=${rss()}MB`)
for (let i = 1; i <= 240; i++) {
  for (const f of files) { try { await parseForSafety(f, "x=1\n") } catch {} }
  if (i % 60 === 0) console.log(`cycle i=${i} rss=${rss()}MB`)
}
console.log("DONE")
