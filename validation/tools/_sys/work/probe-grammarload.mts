// Count grammar ALLOCATIONS per pass. Distinguishes:
//   reload-per-pass  -> eviction is churning grammars that can never be freed (our policy)
//   load-once        -> the retention is expected; leak is elsewhere
import { parseForSafety } from "../../../../src/ast/safety-primitives"
const files = ["a.ts","a.py","a.go","a.rs","a.c","a.cpp","a.java","a.kt","a.swift","a.rb","a.lua","a.sql"]
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
const origLog = console.log
let loads = 0
// The engine logs "language grammar allocated" via its own logger to stdout; count via a marker
for (let pass = 1; pass <= 3; pass++) {
  for (const f of files) { try { await parseForSafety(f, "x=1\n") } catch {} }
  origLog(`pass ${pass} rss=${rss()}MB`)
}
origLog("DONE")
