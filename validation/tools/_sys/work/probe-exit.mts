import { parseForSafety } from "../../../../src/ast/safety-primitives"
const files = ["a.ts","a.py","a.go","a.rs","a.c","a.cpp","a.java","a.kt","a.swift","a.rb","a.lua","a.sql","a.html","a.css","a.json","a.yaml"]
for (let i = 1; i <= 4; i++) for (const f of files) { try { await parseForSafety(f, "x=1\n") } catch {} }
console.log("work done; now forcing a hard exit")
process.exit(0)
