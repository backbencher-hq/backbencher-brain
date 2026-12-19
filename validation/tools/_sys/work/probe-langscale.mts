// Does RSS scale with the NUMBER OF DISTINCT LANGUAGES resident, or with parses?
import { parseForSafety } from "../../../../src/ast/safety-primitives"
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
const all = ["a.ts","a.py","a.go","a.rs","a.c","a.cpp","a.java","a.kt","a.swift","a.rb","a.lua","a.sql"]
const n = Number(process.argv[2] ?? 12)
const langs = all.slice(0, n)
const before = rss()
// Warm: load each grammar once.
for (const f of langs) { try { await parseForSafety(f, "x=1\n") } catch {} }
const warm = rss()
// Then do 200 rounds of the SAME set — loads are cached, so this measures per-parse cost.
for (let i = 1; i <= 200; i++) for (const f of langs) { try { await parseForSafety(f, "x=1\n") } catch {} }
console.log(`langs=${n} before=${before}MB warm=${warm}MB after=${rss()}MB delta=${rss()-warm}MB`)
